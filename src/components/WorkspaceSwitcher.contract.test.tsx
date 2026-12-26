import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

describe('WorkspaceSwitcher multi-branch entry flow', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/components/WorkspaceSwitcher.tsx'), 'utf8')

  it('loads branch choices for a pending workspace before switching the active token', () => {
    expect(source).toContain('const branchWorkspace = pendingWorkspace || current')
    expect(source).toContain('enabled: Boolean(branchWorkspace && isAuthenticated && open && (branchListOpen || pendingWorkspace))')
    expect(source).toContain('if (ws.branchSelectionRequired && !ws.branchId)')
    expect(source).toContain('setPendingWorkspace(ws)')
    expect(source).toContain('const selected = { ...targetWorkspace, branchId: branch.id, branchSelectionRequired: false }')
  })

  it('does not replace the active workspace until the user selects a permitted branch', () => {
    const start = source.indexOf('const pick = async')
    const end = source.indexOf('const pickBranch = async', start)
    const pick = source.slice(start, end)
    expect(pick).toContain('setPendingWorkspace(ws)')
    const selectionGuardEnd = pick.indexOf('setPendingWorkspace(null)')
    const selectionGuard = pick.slice(0, selectionGuardEnd)
    expect(selectionGuard).toContain('if (ws.branchSelectionRequired && !ws.branchId)')
    expect(selectionGuard).toContain('setPendingWorkspace(ws)')
    expect(selectionGuard).toContain('return')
    expect(selectionGuard).not.toContain('switchWorkspace(ws)')
    expect(pick.indexOf('switchWorkspace(ws)')).toBeGreaterThan(selectionGuardEnd)
    expect(source).toContain('const targetWorkspace = pendingWorkspace || current')
  })

  it('clears a pending target when the menu is dismissed or navigates to all workspaces', () => {
    const outsideStart = source.indexOf('const onDoc')
    const outsideEnd = source.indexOf('const onViewport', outsideStart)
    expect(source.slice(outsideStart, outsideEnd)).toContain('setPendingWorkspace(null)')
    expect(source).toContain("setPendingWorkspace(null); navigate('/workspaces')")
  })

  it('shows an explicit offboarding/assignment message when there are no active branches', () => {
    expect(source).toContain('Нет действующих назначений. Обратитесь к администратору организации.')
  })
})
