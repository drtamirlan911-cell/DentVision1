import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('web design system contracts', () => {
  it('provides a keyboard-reachable skip link and main content target', () => {
    const layout = read('src/layouts/IntelligenceLayout.tsx')
    const css = read('src/styles/global.css')

    expect(layout).toContain('className="dv-skip-link" href="#main-content"')
    expect(layout).toContain('id="main-content"')
    expect(layout).toContain('tabIndex={-1}')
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

  it('raises shared form, tab and button hit targets to 44px on coarse-pointer devices', () => {
    const button = read('src/components/ui/ds/Button.tsx')
    const input = read('src/components/ui/ds/Input.tsx')
    const tabs = read('src/components/ui/ds/Misc.tsx')
    const datePicker = read('src/components/ui/ds/DatePicker.tsx')
    const css = read('src/styles/global.css')
    const cashier = read('src/pages/crm/Cashier.tsx')
    const schedule = read('src/pages/crm/Schedule.tsx')

    expect(button).toContain('dv-touch-target')
    expect(button).toContain('dv-touch-target--square')
    expect(input).toContain('dv-touch-target')
    expect(tabs).toContain('dv-touch-target dv-touch-target--square')
    expect(datePicker).toContain('dv-touch-target')
    expect(css).toContain('@media (pointer: coarse)')
    expect(css).toContain('min-height: 44px !important')
    expect(css).toContain('min-width: 44px !important')
    expect(cashier).toContain('dv-touch-target pl-9')
    expect(schedule).toContain('min-h-10 dv-touch-target')
  })

  it('keeps supplier and dental-lab primary navigation active on their canonical home routes', () => {
    const navigation = read('src/lib/workspaceNavigation.ts')
    const roleGate = read('e2e/tests/role-design-gate.spec.ts')

    expect(navigation).toContain("path: '/supplier'")
    const partnerNavigation = read('src/lib/partnerWorkspaceNavigation.ts')
    const sidebar = read('src/layouts/EcosystemSidebar.tsx')
    expect(partnerNavigation).not.toContain("item('overview', 'Обзор компании', '/supplier', 'supplier')")
    expect(sidebar).toContain("id: 'active-workspace'")
    expect(sidebar).toContain('shouldShowPartnerWorkspaceHomeShortcut')
    expect(navigation).toContain("path: '/diagnostics/lab?workspace=dental-lab'")
    expect(roleGate).toContain("home: '/supplier'")
    expect(roleGate).toContain("home: '/diagnostics/lab?workspace=dental-lab'")
    expect(roleGate).toContain("primarySidebarLabel: 'Производственная доска'")
    expect(roleGate).toContain("let sidebarText = ''")
    expect(roleGate).toContain('sidebarText = accessibleSidebarText')
  })

  it('keeps the clinic-to-dental-lab transfer action readable in narrow cards', () => {
    const clinicLab = read('src/pages/crm/Lab.tsx')

    expect(clinicLab).toContain('min-w-0 max-w-full whitespace-normal break-words text-left leading-tight')
    expect(clinicLab).toContain('Передать в зуботехническую лабораторию')
  })

  it('keeps route navigation semantic and browser-native', () => {
    const diagnostics = read('src/pages/diagnostics/DiagnosticsLayout.tsx')
    const sidebar = read('src/layouts/EcosystemSidebar.tsx')

    expect(diagnostics).toContain("import { Link, useOutlet, useLocation, Navigate } from 'react-router-dom'")
    expect(diagnostics).toContain('const outlet = useOutlet()')
    expect(diagnostics).toContain('<Link key={item.id} to={item.path}')
    expect(diagnostics).not.toContain('navigate(item.path)')
    expect(sidebar).toContain("import { Link, useLocation } from 'react-router-dom'")
    expect(sidebar).toContain('<Link key={item.id} to={item.path}')
    expect(sidebar).not.toContain('onClick={() => go(item.path)}')
  })

  
  it('keeps the compact AI workspace inside the shell viewport', () => {
    const layout = read('src/layouts/IntelligenceLayout.tsx')
    const workspace = read('src/components/intelligence/AIWorkspaceIndex.tsx')

    expect(layout).toContain("isAIWorkspaceRoute && 'h-full min-h-0'")
    expect(workspace).toContain('<main className="flex min-h-0 min-w-0 flex-1 flex-col">')
  })

  it('uses semantic, wrapping tabs and a tablet-safe hero in Academy OS', () => {
    const academy = read('src/pages/school/School.tsx')

    expect(academy).toContain("import { Tabs } from '@/components/ui/ds/Misc'")
    expect(academy).toContain('ariaLabel="Разделы Academy OS"')
    expect(academy).toContain('wrap')
    expect(academy).toContain('lg:flex-row lg:items-center lg:justify-between')
    expect(academy).not.toContain('dv-academy-tabs flex gap-1 overflow-x-auto')
  })

  it('makes the shared tab primitive operable from the keyboard', () => {
    const tabs = read('src/components/ui/ds/Misc.tsx')

    expect(tabs).toContain('tabIndex={isActive ? 0 : -1}')
    expect(tabs).toContain("event.key === 'ArrowRight'")
    expect(tabs).toContain("event.key === 'ArrowLeft'")
    expect(tabs).toContain("event.key === 'Home'")
    expect(tabs).toContain("event.key === 'End'")
  })

  it('keeps dental selection and diagnostic admin actions at usable dimensions', () => {
    const toothSelector = read('src/components/diagnostics/ToothSelector.tsx')
    const calendar = read('src/pages/diagnostics/DiagnosticCalendar.tsx')
    const centers = read('src/pages/diagnostics/CenterList.tsx')

    expect(toothSelector).toContain('style={{ width: 36, minWidth: 36, flex: \'0 0 36px\' }}')
    expect(toothSelector).toContain('inline-flex h-11 w-9 shrink-0')
    expect(toothSelector).toContain('className={cn(\'flex items-center justify-center rounded border')
    expect(toothSelector).toContain('dv-scroll-x -mx-1 px-1')
    const labs = read('src/pages/diagnostics/LabList.tsx')
    expect(labs).toContain('inline-flex h-11 w-11 shrink-0')
    expect(labs).toContain('flex min-w-0 flex-1 items-center gap-3')
    expect(calendar).toContain('h-11 w-11 shrink-0')
    expect(centers).toContain('h-11 w-11 shrink-0')
  })

  it('keeps platform admin tabs readable without compressing labels', () => {
    const quality = read('src/pages/superadmin/QualityCenterTab.tsx')
    const finance = read('src/pages/superadmin/FinanceTab.tsx')
    const aiGovernance = read('src/pages/superadmin/AIGovernanceTab.tsx')

    expect(quality).toContain('grid grid-cols-2 gap-1')
    expect(quality).toContain('min-h-[44px] w-full min-w-0')
    expect(finance).toContain('grid grid-cols-2 gap-1')
    expect(finance).toContain('text-center text-sm font-medium leading-tight')
    expect(aiGovernance).toContain('grid grid-cols-2 gap-1')
    expect(aiGovernance).toContain('min-h-[44px] w-full min-w-0')
  })

  it('keeps loading feedback typographically consistent', () => {
    const button = read('src/components/ui/ds/Button.tsx')
    expect(button).toContain("loadingText || 'Loading…'")
    expect(button).not.toContain("loadingText || 'Loading...'")
  })

  it('uses exact KZT minor-unit formatting across diagnostic and supplier finance', () => {
    const formatter = read('src/lib/formatters.ts')
    const cashier = read('src/pages/diagnostics/workspace/CashierTab.tsx')
    const register = read('src/pages/diagnostics/workspace/PartnerCashRegister.tsx')
    const payouts = read('src/pages/diagnostics/workspace/DiagnosticCenterPayouts.tsx')
    const finance = read('src/pages/diagnostics/workspace/PartnerFinanceControls.tsx')
    const supplier = read('src/pages/supplier/SupplierWorkspace.tsx')

    expect(formatter).toContain("BigInt(String(value ?? '0'))")
    expect(formatter).toContain("currency: 'KZT'")
    expect(cashier).toContain("formatKztAmount(String(referral.cost ?? '0'))")
    expect(register).toContain("import { formatKztMinor } from '@/lib/formatters'")
    expect(payouts).toContain('formatKztMinor(data.availableBalanceMinor)')
    expect(finance).toContain('formatKztMinor(record.amountMinor)')
    expect(supplier).toContain('return formatKztMinor(minor)')
    expect(supplier).toContain('text-warning')
    expect(supplier).not.toContain('text-amber-100')
    expect(supplier).not.toContain('text-emerald-100')
  })


  it('uses native links for bottom navigation routes and buttons only for actions', () => {
    const bottomNav = read('src/layouts/BottomNav.tsx')

    expect(bottomNav).toContain("import { Link, useNavigate, useLocation } from 'react-router-dom'")
    expect(bottomNav).toContain('const MotionLink = motion(Link)')
    expect(bottomNav).toContain('<MotionLink')
    expect(bottomNav).toContain('to={item.path}')
    expect(bottomNav).toContain('<motion.button')
    expect(bottomNav).toContain('handleActionClick(item)')
    expect(bottomNav).not.toContain('handleNavClick(item)')
  })


  it('associates shared form errors with their inputs and announces updates', () => {
    const inputs = read('src/components/ui/ds/Input.tsx')
    const switches = read('src/components/ui/ds/Misc.tsx')

    expect((inputs.match(/aria-invalid=\{error \? true : props\['aria-invalid'\]\}/g) || [])).toHaveLength(3)
    expect((inputs.match(/aria-describedby=\{describedBy\}/g) || [])).toHaveLength(3)
    expect((inputs.match(/role="status" aria-live="polite"/g) || [])).toHaveLength(3)
    expect(switches).toContain("aria-label={ariaLabel || label || 'Переключатель'}")
    expect(switches).toContain("<div className={cn('flex items-center gap-2'")
    expect(switches).not.toContain("<label className={cn('flex items-center gap-2 cursor-pointer'")
  })


  it('honors reduced-motion preferences in shared controls and workspace chrome', () => {
    const button = read('src/components/ui/ds/Button.tsx')
    const input = read('src/components/ui/ds/Input.tsx')
    const bottomNav = read('src/layouts/BottomNav.tsx')
    const sidebar = read('src/layouts/EcosystemSidebar.tsx')
    const layout = read('src/layouts/IntelligenceLayout.tsx')

    expect(button).toContain('const prefersReducedMotion = useReducedMotion()')
    expect(button).toContain('!prefersReducedMotion ? { y: -1 } : undefined')
    expect(input.match(/const prefersReducedMotion = useReducedMotion\(\)/g) || []).toHaveLength(3)
    expect(input).toContain('transition={{ duration: prefersReducedMotion ? 0 : 0.2 }}')
    expect(bottomNav).toContain('whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}')
    expect(sidebar).toContain("transition={prefersReducedMotion ? { duration: 0 }")
    expect(layout).toContain("initial={prefersReducedMotion ? false : { x: 380, opacity: 0 }}")
    expect(layout).toContain("initial={prefersReducedMotion ? false : { y: '100%' }}")
  })

  it('keeps Framer Motion transitions reduced-motion aware and avoids nested panel travel', () => {
    const context = read('src/components/intelligence/ContextPanel.tsx')
    const composer = read('src/components/intelligence/AIInputArea.tsx')
    const palette = read('src/components/CommandPalette.tsx')
    const greeting = read('src/components/ai/GreetingArea.tsx')
    const css = read('src/styles/global.css')

    expect(context).toContain('const prefersReducedMotion = useReducedMotion()')
    expect(context).toContain('initial={prefersReducedMotion ? false : { opacity: 0 }}')
    expect(context).not.toContain('x: 20')
    expect(context).not.toContain('transition-all')
    expect(composer).toContain('const prefersReducedMotion = useReducedMotion()')
    expect(composer).toContain('animate={prefersReducedMotion ? undefined : { rotate: 360 }}')
    expect(composer).toContain('prefersReducedMotion ? (')
    expect(composer).toContain('whileTap={prefersReducedMotion ? undefined')
    expect(palette).toContain('const prefersReducedMotion = useReducedMotion()')
    expect(palette).toContain('transition={prefersReducedMotion ? { duration: 0 }')
    expect(greeting).toContain('const prefersReducedMotion = useReducedMotion()')
    expect(greeting).toContain('text-info bg-info/10 border-info/20')
    expect((css.match(/@media \(prefers-reduced-motion: reduce\)/g) || [])).toHaveLength(1)
  })


  it('honours reduced motion and preserves focus in the shared modal', () => {
    const modal = read('src/components/ui/ds/Modal.tsx')
    const focusHook = read('src/components/ui/ds/useDialogAccessibility.ts')

    expect(modal).toContain('const prefersReducedMotion = useReducedMotion()')
    expect(modal).toContain('transition={prefersReducedMotion ? { duration: 0 }')
    expect(focusHook).toContain('previousFocus.focus({ preventScroll: true })')
    expect(modal).toContain('aria-labelledby={title ? titleId : undefined}')
    expect(modal).toContain('aria-describedby={description ? descriptionId : undefined}')
  })

  it('uses a compact tablet sidebar by default while preserving explicit user choice', () => {
    const store = read('src/store/ui.store.ts')
    const layout = read('src/layouts/IntelligenceLayout.tsx')
    const sidebar = read('src/layouts/EcosystemSidebar.tsx')
    const responsive = read('src/lib/sidebarLayout.ts')

    expect(store).toContain('resolveSidebarCollapsedPreference(localStorage.getItem')
    expect(responsive).toContain('viewportWidth >= 768 && viewportWidth < 1024')
    expect(layout).toContain('transition-[padding] duration-200 ease-out')
    expect(sidebar).toContain('duration: 0.2, ease: [0.16, 1, 0.3, 1]')
  })


  it('keeps collapsed tablet sidebar brand and controls at accessible target sizes', () => {
    const sidebar = read('src/layouts/EcosystemSidebar.tsx')

    expect(sidebar).toContain("collapsed && !isMobile && 'w-full justify-center'")
    expect(sidebar).toContain('aria-label="Развернуть меню"')
    expect(sidebar).toContain('aria-label="Поиск команд"')
    expect(sidebar).toContain('className="flex min-h-11 w-full')
  })


  it('keeps the mobile AI workspace viewport-bound above the fixed bottom navigation', () => {
    const layout = read('src/layouts/IntelligenceLayout.tsx')
    const css = read('src/styles/global.css')
    const compactComposer = css.split("html[data-shell='compact'] .dv-composer-pad {")[1]?.split('}')[0] || ''

    expect(layout).toContain("const isAIWorkspaceRoute = location.pathname === '/ai'")
    expect(layout).toContain("h-[calc(100dvh-4rem-var(--dv-bottomnav-height,3.5rem)-var(--dv-safe-bottom))]")
    expect(layout).toContain("isAIWorkspaceRoute && 'min-h-0 overflow-hidden pb-0'")
    expect(compactComposer).toContain('padding-bottom: 0.75rem')
    expect(compactComposer).not.toContain('var(--dv-bottomnav-height)')
  })


  it('keeps AI visual evidence data-ready and makes unavailable cashier actions visibly disabled', () => {
    const ai = read('src/components/intelligence/AIWorkspaceIndex.tsx')
    const mobileGate = read('e2e/tests/mobile-design-gate.spec.ts')
    const cashier = read('src/pages/crm/Cashier.tsx')

    expect(ai).toContain("data-testid=\"ai-workspace\" data-briefing-ready={briefingReady ? 'true' : 'false'}")
    expect(mobileGate).toContain("toHaveAttribute('data-briefing-ready', 'true'")
    expect(cashier).toContain('const prefersReducedMotion = useReducedMotion()')
    expect(cashier).toContain("variant={payableAmount === null ? 'secondary' : 'primary'}")
    expect(cashier).toContain('Укажите положительную стоимость услуги перед приёмом оплаты.')
  })


  it('exposes stable selectors for responsive bottom-navigation geometry checks', () => {
    const bottomNav = read('src/layouts/BottomNav.tsx')
    const mobileGate = read('e2e/tests/mobile-design-gate.spec.ts')

    expect(bottomNav).toContain('data-testid="bottom-navigation"')
    expect(mobileGate).toContain("document.querySelector('[data-testid=\"bottom-navigation\"]')")
  })


  it('keeps finance summary loading, error and reduced-motion states explicit', () => {
    const strip = read('src/components/crm/finance/FinancePnLStrip.tsx')
    const cashier = read('src/pages/crm/Cashier.tsx')
    const mobileGate = read('e2e/tests/mobile-design-gate.spec.ts')

    expect(strip).toContain('data-testid="finance-pnl-strip"')
    expect(strip).toContain("data-loading={loading ? 'true' : 'false'}")
    expect(strip).toContain("data-error={error ? 'true' : 'false'}")
    expect(strip).toContain("error ? '—' : money(revenue)")
    expect(strip).toContain('const prefersReducedMotion = useReducedMotion()')
    expect(cashier).toContain('setFinanceReportError(true)')
    expect(cashier).toContain('Повторить')
    expect(mobileGate).toContain("getByTestId('finance-pnl-strip')).toHaveAttribute('data-loading', 'false'")
  })


  it('keeps the AI composer hint readable and stable for voice status changes', () => {
    const composer = read('src/components/intelligence/AIInputArea.tsx')

    expect(composer).toContain('dv-composer-hint min-h-4 text-center text-[11px] leading-4')
    expect(composer).toContain('role="status" aria-live="polite"')
    expect(composer).toContain('<span className="text-txt-muted">')
    expect(composer).not.toContain('text-txt-ghost/40')
  })


  it('keeps collapsed tablet destinations discoverable without widening the rail', () => {
    const sidebar = read('src/layouts/EcosystemSidebar.tsx')
    const css = read('src/styles/global.css')
    const roleGate = read('e2e/tests/role-design-gate.spec.ts')

    const tooltip = read('src/components/ui/ds/Tooltip.tsx')

    expect(sidebar).toContain('data-tooltip={collapsed && !isMobile ? item.label : undefined}')
    expect(sidebar).toContain('<Tooltip key={item.id} content={item.label} side="right"')
    expect(tooltip).toContain('createPortal(')
    expect(tooltip).toContain('role="tooltip"')
    expect(tooltip).toContain("const describedBy = [originalDescribedBy, open ? tooltipId : undefined]")
    expect(tooltip).toContain("'aria-describedby': describedBy")
    expect(roleGate).toContain("info.project.name.startsWith('role-tablet-')")
    expect(roleGate).toContain("toHaveAttribute('aria-current', 'page')")
  })


  it('honours reduced motion in every shared overlay and disclosure primitive', () => {
    const drawer = read('src/components/ui/ds/Drawer.tsx')
    const bottomSheet = read('src/components/ui/ds/BottomSheet.tsx')
    const popover = read('src/components/ui/ds/Popover.tsx')
    const dropdown = read('src/components/ui/ds/Dropdown.tsx')
    const tooltip = read('src/components/ui/ds/Tooltip.tsx')
    const accordion = read('src/components/ui/ds/Accordion.tsx')

    for (const component of [drawer, bottomSheet, popover, dropdown, tooltip, accordion]) {
      expect(component).toContain('useReducedMotion')
      expect(component).toContain('prefersReducedMotion ? { duration: 0 }')
    }
    expect(bottomSheet).toContain('<div aria-hidden="true" className="h-1 w-10 rounded-full bg-txt-muted/40" />')
  })


  it('keeps patient card names and status badges independent in narrow grids', () => {
    const patients = read('src/pages/crm/Patients.tsx')

    expect(patients).toContain('className="mb-3 flex min-w-0 items-start gap-3"')
    expect(patients).toContain('className="min-w-0 flex-1"')
    expect(patients).toContain('break-words text-sm font-semibold leading-snug')
    expect(patients).toContain('className="shrink-0 whitespace-nowrap"')
    expect(patients).toContain('const prefersReducedMotion = useReducedMotion()')
    expect(patients).toContain("animate={prefersReducedMotion ? undefined : 'show'}")
  })

  it('renders shared tooltips in a portal with accessible descriptions', () => {
    const tooltip = read('src/components/ui/ds/Tooltip.tsx')
    const sidebar = read('src/layouts/EcosystemSidebar.tsx')

    expect(tooltip).toContain('createPortal(')
    expect(tooltip).toContain('role="tooltip"')
    expect(tooltip).toContain("const describedBy = [originalDescribedBy, open ? tooltipId : undefined]")
    expect(tooltip).toContain("'aria-describedby': describedBy")
    expect(tooltip).toContain("className={cn('inline-flex', triggerClassName)}")
    expect(sidebar).toContain('<Tooltip key={item.id} content={item.label} side="right"')
  })


  it('keeps popovers and dropdown menus accessible inside their owning dialog', () => {
    const popover = read('src/components/ui/ds/Popover.tsx')
    const dropdown = read('src/components/ui/ds/Dropdown.tsx')

    expect(popover).toContain('createPortal(')
    expect(popover).toContain('aria-haspopup')
    expect(popover).toContain('aria-expanded')
    expect(popover).toContain('registerDialogFocusBranch')
    expect(dropdown).toContain('@radix-ui/react-dropdown-menu')
    expect(dropdown).toContain('DropdownMenuPrimitive.Portal')
    expect(dropdown).toContain('registerDialogFocusBranch')
  })


  it('uses the same focus and scroll contract for modal, drawer and bottom sheet', () => {
    const hook = read('src/components/ui/ds/useDialogAccessibility.ts')
    const modal = read('src/components/ui/ds/Modal.tsx')
    const drawer = read('src/components/ui/ds/Drawer.tsx')
    const bottomSheet = read('src/components/ui/ds/BottomSheet.tsx')

    for (const source of [modal, drawer, bottomSheet]) {
      expect(source).toContain('useDialogAccessibility({ open, onClose, contentRef })')
    }
    expect(hook).toContain("event.key === 'Escape'")
    expect(hook).toContain("event.key !== 'Tab'")
    expect(hook).toContain('registerDialogFocusBranch')
    expect(hook).toContain('dialog.branches')
    expect(hook).toContain("document.body.style.overflow = 'hidden'")
    expect(hook).toContain('previousFocus.focus({ preventScroll: true })')
    expect(drawer).toContain('aria-modal="true"')
    expect(bottomSheet).toContain('aria-modal="true"')
  })


  it('uses one ordered semantic elevation scale for application overlays', () => {
    const css = read('src/styles/global.css')
    const tailwind = read('tailwind.config.js')
    const modal = read('src/components/ui/ds/Modal.tsx')
    const drawer = read('src/components/ui/ds/Drawer.tsx')
    const bottomSheet = read('src/components/ui/ds/BottomSheet.tsx')
    const popover = read('src/components/ui/ds/Popover.tsx')
    const dropdown = read('src/components/ui/ds/Dropdown.tsx')
    const tooltip = read('src/components/ui/ds/Tooltip.tsx')
    const toast = read('src/components/ui/ds/Toast.tsx')
    const bottomNav = read('src/layouts/BottomNav.tsx')

    for (const token of [
      '--dv-z-chrome: 20',
      '--dv-z-navigation: 40',
      '--dv-z-floating: 60',
      '--dv-z-dialog: 100',
      '--dv-z-popover: 120',
      '--dv-z-tooltip: 140',
      '--dv-z-toast: 160',
    ]) expect(css).toContain(token)

    for (const layer of ['chrome', 'navigation', 'floating', 'dialog', 'popover', 'tooltip', 'toast']) {
      expect(tailwind).toContain(`${layer}: 'var(--dv-z-${layer})'`)
    }

    expect(modal).toContain('z-dialog')
    expect(drawer).toContain('z-dialog')
    expect(bottomSheet).toContain('z-dialog')
    expect(popover).toContain('z-popover')
    expect(dropdown).toContain('z-popover')
    expect(tooltip).toContain('z-tooltip')
    expect(toast).toContain('z-toast')
    expect(bottomNav).toContain('z-navigation')
    expect(tooltip).not.toContain('z-[9999]')
    expect(toast).not.toContain('z-[9999]')
  })



  it('keeps shared charts theme-aware and gives empty data an explicit state', () => {
    const charts = read('src/components/charts/Charts.tsx')

    expect(charts).toContain("'var(--dv-text-muted)'")
    expect(charts).toContain("'var(--dv-surface-1)'")
    expect(charts).toContain("'var(--dv-border-subtle)'")
    expect(charts).toContain('Нет данных за выбранный период')
    expect(charts).toContain('role={dataLength > 0 ? \'img\' : \'status\'}')
    expect(charts).not.toContain('#111827')
    expect(charts).not.toContain('rgba(255,255,255,0.05)')
  })


  it('uses the shared KPI primitive for partner ledger, cash reconciliation and settlements', () => {
    const partnerFinance = read('src/pages/diagnostics/PartnerFinanceControls.tsx')
    const partnerCash = read('src/pages/diagnostics/workspace/PartnerCashRegister.tsx')
    const settlements = read('src/pages/diagnostics/DiagnosticSettlements.tsx')

    expect(partnerFinance).toContain('<StatCard')
    expect(partnerFinance).toContain('commissionNetMinor')
    expect(partnerFinance).toContain('partnerNetAfterRefundMinor')
    expect(partnerFinance).toContain("tone={hasVariance ? 'warning' : 'success'}")
    expect(partnerCash).toContain('<StatCard')
    expect(partnerCash).toContain('expectedPaidMinor')
    expect(partnerCash).toContain('recordedPaidMinor')
    expect(partnerCash).toContain('differenceMinor')
    expect(settlements).toContain('<StatCard')
    expect(settlements).toContain('totals.countDue')
    expect(settlements).toContain('Подтверждённые платежи')
  })


  it('keeps Super Admin metrics and platform finance tables on the shared visual language', () => {
    const admin = read('src/pages/SuperAdmin.tsx')
    const finance = read('src/pages/superadmin/FinanceTab.tsx')

    expect(admin).toContain('max-w-[1680px]')
    expect(admin).toContain('label="Открытые обращения"')
    expect(admin).toContain('Состояние экосистемы')
    expect(admin).toContain('sticky top-0 z-[1]')
    expect(admin).not.toContain('text-2xl font-bold text-dv-gold')

    expect(finance).toContain('<StatCard label="Завершённых транзакций"')
    expect(finance).toContain('<StatCard label="Ожидающих"')
    expect(finance).toContain('<StatCard label="Выручка"')
    expect(finance).toContain('sticky top-0 z-[1]')
    expect(finance).not.toContain('hover:bg-white/[0.02]')
    expect(finance).not.toContain('bg-[#F59E0B]/10')
  })


  it('keeps cash, stock and diagnostic patient states consistent and accessible', () => {
    const medicalLabCash = read('src/pages/diagnostics/MedicalLabCashRegister.tsx')
    const inventory = read('src/pages/crm/Inventory.tsx')
    const medicalCard = read('src/pages/crm/MedicalCard.tsx')

    expect(medicalLabCash).toContain('<StatCard')
    expect(medicalLabCash).toContain('tone={isReconciled ? \'success\' : \'warning\'}')
    expect(medicalLabCash).toContain('aria-label="Загрузка кассового журнала медицинской лаборатории"')
    expect(medicalLabCash).toContain('Другие способы')
    expect(medicalLabCash).not.toContain('data.scope.branchId')

    expect(inventory).toContain('aria-label={`Редактировать товар: ${item.name}`}')
    expect(inventory).toContain('min-h-9 max-w-full')
    expect(inventory).toContain('dv-touch-target')
    expect(medicalCard).toContain("queryKey: ['patient-diagnostic-referrals', clinicId, patientId]")
    expect(medicalCard).toContain('if (referralsQuery.isError)')
    expect(medicalCard).toContain('Список не считается пустым.')
    expect(medicalCard).toContain('referralsQuery.refetch()')
    expect(medicalCard).toContain('clinicId={clinic.id}')
  })

  it('keeps price-list data scoped to the active clinic and confirms writes before showing success', () => {
    const priceList = read('src/pages/crm/PriceList.tsx')

    expect(priceList).toContain("const requestGenerationRef = useRef(0)")
    expect(priceList).toContain("setPriceListStatus(clinicIdAtStart ? 'loading' : 'error')")
    expect(priceList).toContain("setPriceListStatus('error')")
    expect(priceList).toContain('requestGeneration !== requestGenerationRef.current')
    expect(priceList).toContain('<QueryError')
    expect(priceList).toContain('aria-label="Загрузка прайса клиники"')
    expect(priceList).toContain('const saved = await handleSavePrice')
    expect(priceList).toContain('if (!saved) return')
    expect(priceList).toContain('Не удалось сбросить цену. Текущие значения сохранены.')
    expect(priceList).not.toContain('catch { /* keep defaults */ }')
    expect(read('src/components/ui/ds/QueryError.tsx')).toContain('className="min-h-11"')
  })

  it('uses explicit accessible actions when cards contain other interactive controls', () => {
    const inventory = read('src/pages/crm/Inventory.tsx')
    const staff = read('src/pages/crm/Staff.tsx')

    expect(inventory).toContain('aria-label={`Редактировать товар: ${item.name}`}')
    expect(inventory).not.toContain('interactive={canWrite}')
    expect(staff).toContain('aria-label={`Открыть профиль сотрудника: ${member.name}`}')
    expect(staff).not.toContain('className="overflow-hidden cursor-pointer group"')
  })

  it('does not confuse supplier workspace lookup and dashboard failures with empty business data', () => {
    const supplier = read('src/pages/supplier/SupplierWorkspace.tsx')

    expect(supplier).toContain('const [contextsLoadError, setContextsLoadError] = useState(false)')
    expect(supplier).toContain('setContextsLoadError(true)')
    expect(supplier).toContain('if (contextsLoadError)')
    expect(supplier).toContain('Сбой получения доступных рабочих пространств не означает, что у вас нет кабинета.')
    expect(supplier).toContain('const [meResult, dashResult] = await Promise.allSettled([')
    expect(supplier).toContain('const loadGeneration = ++loadAllGenerationRef.current')
    expect(supplier).toContain('loadAllGenerationRef.current !== loadGeneration')
    expect(supplier).toContain('loadAllGenerationRef.current += 1')

    const supplierLoadAll = supplier.slice(
      supplier.indexOf('const loadAll = useCallback'),
      supplier.indexOf('const refreshDeliveryZones'),
    )
    expect(supplierLoadAll).not.toContain('setProfileLoadError(false)')
    expect(supplierLoadAll).not.toContain('setDashboardLoadError(false)')
    expect(supplier).toContain('setProfileLoadError(!profileLoaded)')
    expect(supplier).toContain('setDashboardLoadError(!dashboardLoaded)')
    expect(supplier).toContain('if (profileLoadError || dashboardLoadError)')
    expect(supplier).not.toContain('api.supplierWs.dashboard(t).catch(() => null)')
  })

  it('does not render cached cross-clinic history while the consent-scoped query is refreshing', () => {
    const medicalCard = read('src/pages/crm/MedicalCard.tsx')

    expect(medicalCard).toContain('crossClinicHistoryQuery.isPending || crossClinicHistoryQuery.isFetching')
    expect(medicalCard).toContain('assignmentsQuery.isPending || assignmentsQuery.isFetching || assignmentsQuery.isError')
  })

  it('labels and themes finance register tables without changing their accounting columns', () => {
    const clinicCashier = read('src/pages/crm/Cashier.tsx')
    const partnerFinance = read('src/pages/diagnostics/PartnerFinanceControls.tsx')

    expect(clinicCashier).toContain('aria-label="Последние кассовые операции"')
    expect(clinicCashier).toContain('aria-label="Реестр операций кассы"')
    expect(clinicCashier).toContain('min-w-[920px]')
    expect(clinicCashier).toContain('sticky top-0 z-[1]')
    expect(partnerFinance).toContain('aria-label="Финансовая аналитика по филиалам"')
    expect(partnerFinance).toContain('aria-label="Сверка финансов по филиалам"')
    expect(partnerFinance).toContain('Комиссия net')
    expect(partnerFinance).toContain('Доля партнёра net')
    expect(partnerFinance).toContain('sticky top-0 z-[1]')
  })


  it('shows the active clinic context across the clinical treatment workflow', () => {
    const plans = read('src/pages/crm/TreatmentPlans.tsx')
    const visits = read('src/pages/crm/Visits.tsx')
    const chart = read('src/pages/crm/DentalChart.tsx')

    expect(plans).toContain('authClinic?.name')
    expect(visits).toContain('{clinic.name || \'Клиника\'}')
    expect(chart).toContain('workspaceDisplayName')
    for (const page of [plans, visits, chart]) {
      expect(page).toContain('max-w-[1680px]')
      expect(page).toContain('min-w-0')
    }
  })


  it('renders the dental-lab dashboard with a content-shaped loading skeleton and distinct retry state', () => {
    const lab = read('src/pages/diagnostics/DentalLabPlatform.tsx')

    expect(lab).toContain('Загрузка кабинета зуботехнической лаборатории')
    expect(lab).toContain('aria-busy="true"')
    expect(lab).toContain('grid-cols-[minmax(0,1.35fr)_minmax(0,0.8fr)]')
    expect(lab).toContain('className="h-24 rounded-xl"')
    expect(lab).toContain('<QueryError what="кабинет лаборатории"')
    expect(lab).toContain('max-w-[1680px]')
    expect(lab).not.toContain('h-32 animate-pulse rounded-xl bg-surface-2')
  })


  it('does not confuse first-load queues or workspace discovery with empty states', () => {
    const diagnostic = read('src/pages/diagnostics/workspace/DiagnosticWorkspace.tsx')
    const medicalLab = read('src/pages/diagnostics/MedicalLabWorkspace.tsx')

    expect(diagnostic).toContain('contextsLoading && (')
    expect(diagnostic).toContain('Загрузка доступных диагностических организаций')
    expect(diagnostic).toContain('!isOwnOrg && !isSuperadmin && contextsLoading')
    expect(medicalLab).toContain('listQuery.isLoading ? (')
    expect(medicalLab).toContain('Загружаем направления…')
    expect(medicalLab).toContain('Загрузка направлений медицинской лаборатории')
    expect(medicalLab).toContain('!listQuery.isLoading && visibleOrders.map')
    expect(medicalLab).toContain(') : null}')
    expect(medicalLab).toContain('<ListSkeleton count={4} />')
  })


  it('fails closed when patient consent status is unavailable and does not accept unpublished medical-data consent', () => {
    const gate = read('src/pages/patient-portal/ConsentGate.tsx')
    const catalog = read('dentvision-backend/src/modules/compliance/consent.catalog.ts')
    expect(gate).toContain('if (isError || !data)')
    expect(gate).toContain('if (data.allSatisfied === true)')
    expect(gate).toContain("item.type !== 'data_processing'")
    expect(gate).toContain('Полный утверждённый текст этого согласия пока не опубликован')
    expect(gate).not.toContain('if (isError || !data || data.allSatisfied) return <>{children}</>')
    expect(catalog).toContain("link: '/terms'")
    expect(catalog).toContain("link: '/privacy'")
    expect(catalog).toContain("link: '/data-processing'")
    expect(catalog).not.toContain("link: '/legal/data-processing'")
  })

  it('records Terms and Privacy click-wrap for password and Google registration', () => {
    const register = read('src/pages/auth/Register.tsx')
    expect(register).toContain("updateConsent('terms_of_service', true)")
    expect(register).toContain("updateConsent('privacy_policy', true)")
    expect(register).toContain('await recordMandatoryConsents()')
    expect(register).toContain('if (!agreed)')
    expect(register).toContain('href="/terms"')
    expect(register).toContain('href="/privacy"')
  })

  it('does not fabricate a default five-star review and describes clinical case images', () => {
    const profile = read('src/pages/Profile.tsx')
    expect(profile).toContain('Оценка не указана')
    expect(profile).toContain('Изображение до лечения:')
    expect(profile).toContain('Изображение после лечения:')
    expect(profile).not.toContain('r.rating || 5')
  })

  it('offers a data-rights request without representing it as immediate erasure', () => {
    const settings = read('src/pages/Settings.tsx')
    const help = read('src/pages/Help.tsx')
    expect(settings).toContain("navigate('/help?request=data-deletion')")
    expect(settings).toContain('Запросить удаление моих данных')
    expect(help).toContain("params.get('request') === 'data-deletion'")
    expect(help).toContain('Запрос на удаление персональных данных')
    expect(help).toContain('не запускает автоматическое удаление')
    expect(help).toContain('ответственному за privacy/legal')
  })

  it('distinguishes an informational cookie notice from a consent manager', () => {
    const notice = read('src/components/legal/CookieNotice.tsx')
    const cookies = read('src/pages/legal-public/Cookies.tsx')
    const routes = read('src/index.tsx')
    const policy = read('legal/policies/cookie-policy.md')
    expect(notice).toContain('не панель управления согласием')
    expect(notice).toContain('href="/cookies"')
    expect(cookies).toContain('не предоставляет выбор между рекламными')
    expect(routes).toContain('path="cookies"')
    expect(routes).toContain('path="returns"')
    expect(routes).toContain('path="data-processing"')
    expect(routes).toContain('<CookieNotice />')
    expect(policy).not.toContain('_fbp')
    expect(policy).not.toContain('_ga')
  })


  it('derives consent audience from the authenticated context and rejects non-applicable consent types', () => {
    const routes = read('dentvision-backend/src/modules/compliance/compliance.routes.ts')
    const catalog = read('dentvision-backend/src/modules/compliance/consent.catalog.ts')

    expect(routes).toContain('const callerAudience = audienceForRole({')
    expect(routes).toContain('if (!audienceMatches(catalogItem, callerAudience))')
    expect(routes).toContain("code: 'CONSENT_NOT_APPLICABLE'")
    expect(routes).toContain('const audience = audienceForRole({')
    expect(routes).not.toContain('const explicit = req.query.audience')
    expect(catalog).toContain('export function audienceMatches')
  })


  it('makes the shop delivery estimate and exclusion from the payable amount prominent', () => {
    const checkout = read('src/pages/shop/ShopCheckout.tsx')
    const backend = read('dentvision-backend/src/modules/shop/shop.routes.ts')

    expect(checkout).toContain('Доставка не входит в сумму оплаты сейчас.')
    expect(checkout).toContain('Окончательная стоимость и условия доставки согласуются с продавцами отдельно')
    expect(checkout).toContain('К оплате сейчас (товары, без доставки):')
    expect(backend).toContain("deliveryChargeStatus: 'PREVIEW_ONLY'")
    expect(backend).toContain('Delivery is a non-binding estimate at this stage')
  })


  it('excludes diagnoses, free-form patient data and small cohorts from AI marketing context', () => {
    const context = read('dentvision-backend/src/modules/marketing/contentContext.ts')
    const plan = read('dentvision-backend/src/modules/marketing/contentPlan.ts')
    const tests = read('dentvision-backend/src/modules/marketing/contentPlan.test.ts')
    const privacy = read('src/pages/legal-public/Privacy.tsx')

    expect(context).not.toContain('frequentDiagnoses')
    expect(context).not.toContain('icdCode(')
    expect(context).toContain('MIN_MARKETING_AGGREGATE_COUNT = 5')
    expect(context).toContain('approvedServiceNames.has(name.toLowerCase())')
    expect(context).toContain('.filter(([, count]) => count >= MIN_MARKETING_AGGREGATE_COUNT)')
    expect(context).toContain('averagePrice: priceByService.get(name.toLowerCase()) || 0')
    expect(context).not.toContain('(line as { price?: number }).price')
    expect(context).not.toContain('    doctorCount,\n    doctorCount:')
    expect(plan).toContain('caption: p.title')
    expect(plan).not.toContain('p.description')
    expect(tests).toContain('не включает диагнозы и МКБ-10')
    expect(tests).toContain('не раскрывает малые когорты')
    expect(tests).toContain('uses the public price list, not individual appointment prices')
    expect(privacy).toContain('OpenAI API — обработка контекста и генерация текста/изображений')
  })

  it('does not accept draft AI consents and keeps image processing blocked until published', () => {
    const catalog = read('dentvision-backend/src/modules/compliance/consent.catalog.ts')
    const service = read('dentvision-backend/src/modules/compliance/compliance.service.ts')
    const patientAi = read('dentvision-backend/src/modules/ai-patient/aiPatient.routes.ts')
    const imageConsent = read('dentvision-backend/src/modules/ai/os/imageConsent.ts')
    const imageTests = read('dentvision-backend/src/modules/ai/os/imageConsent.test.ts')
    const assistant = read('src/pages/patient-portal/Assistant.tsx')
    const routes = read('src/index.tsx')

    expect(catalog).toContain("documentStatus: 'DRAFT', mandatory: false, link: '/patient-ai-consent'")
    expect(catalog).toContain("documentStatus: 'DRAFT', mandatory: false, link: '/ai-image-consent'")
    expect(service).toContain("accepted && catalogItem.documentStatus === 'DRAFT'")
    expect(service).toContain("code: 'CONSENT_DOCUMENT_NOT_PUBLISHED'")
    expect(patientAi).toContain('await upsertConsent(req.user.id, AI_CONSENT_TYPE, accepted')
    expect(patientAi).toContain('PATIENT_AI_CONSENT_REVOKED')
    expect(patientAi).toContain('resolvePatientForUser(req.user)')
    expect(imageConsent).toContain("if (!patient.userId) return { allowed: false, reason: 'PATIENT_NOT_ASKED' }")
    expect(imageConsent).toContain("consentDocument.documentStatus !== 'PUBLISHED'")
    expect(imageTests).toContain('denies an unregistered patient even when the clinic enabled the feature')
    expect(assistant).toContain("statusQuery.data.consentDocumentStatus !== 'PUBLISHED'")
    expect(assistant).toContain('Отключить ассистента')
    expect(assistant).toContain('Отозвать разрешение')
    expect(routes).toContain('path="patient-ai-consent"')
    expect(routes).toContain('path="ai-image-consent"')
    expect(routes).toContain('path="offer"')
  })

  it('routes automated-processing objections to a high-priority support queue with the three-day legal period', () => {
    const settings = read('src/pages/Settings.tsx')
    const help = read('src/pages/Help.tsx')
    const support = read('dentvision-backend/src/modules/support/support.routes.ts')

    expect(settings).toContain("navigate('/help?request=ai-processing-objection')")
    expect(help).toContain("params.get('request') === 'ai-processing-objection'")
    expect(help).toContain("'/help?request=ai-processing-objection'")
    expect(help).toContain('Возражение по ИИ · 3 рабочих дня')
    expect(support).toContain("sourcePath === '/help?request=ai-processing-objection'")
    expect(support).toContain('SupportTicketPriority.HIGH')
    expect(support).toContain('в течение 3 рабочих дней')
  })

  it('requires a verified adult DOB for AI medical-data processing', () => {
    const age = read('dentvision-backend/src/modules/patient-portal/patientAge.ts')
    const patientLink = read('dentvision-backend/src/modules/patient-portal/patientLink.ts')
    const aiPatient = read('dentvision-backend/src/modules/ai-patient/aiPatient.routes.ts')
    const imageConsent = read('dentvision-backend/src/modules/ai/os/imageConsent.ts')
    const api = read('src/utils/api.ts')
    const ui = read('src/pages/patient-portal/Assistant.tsx')

    expect(age).toContain('export function isAdultPatient')
    expect(patientLink).toContain('select: { id: true, clinicId: true, birthDate: true }')
    expect(aiPatient).toContain('!isAdultPatient(match.birthDate)')
    expect(imageConsent).toContain('!isAdultPatient(patient.birthDate)')
    expect(imageConsent).toContain('PATIENT_AGE_UNVERIFIED_OR_MINOR')
    expect(api).toContain('ageEligible: boolean')
    expect(ui).toContain('возраст пациента не подтверждён как 18+')
  })

})
