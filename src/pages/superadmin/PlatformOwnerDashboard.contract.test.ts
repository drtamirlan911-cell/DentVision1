import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const source = readFileSync(resolve(process.cwd(), 'src/pages/SuperAdmin.tsx'), 'utf8')

describe('Platform Owner overview boundaries', () => {
  it('renders an owner-specific aggregate dashboard instead of clinic operational queues', () => {
    expect(source).toContain('data-testid="platform-owner-dashboard"')
    expect(source).toContain("if (isPlatformOwner) {")
    expect(source).toContain('Активные организации')
    expect(source).toContain('Super Admin операторы')
    expect(source).toContain('Ежедневная работа с клиниками, партнёрами, пользователями и обращениями')
  })

  it('keeps owner shortcuts inside the explicitly allowed governance tabs', () => {
    for (const tab of ['platform-admins', 'audit', 'quality', 'bi', 'agent-activity', 'security']) {
      expect(source).toContain(`handleTabChange('${tab}')`)
    }
    expect(source).toContain("'dashboard', 'quality', 'bi', 'platform-admins', 'audit', 'agent-activity', 'security'")
  })

  it('keeps clinic, user and support lists disabled for the Platform Owner', () => {
    expect(source).toContain('enabled: !isPlatformOwner')
    expect(source).toContain("const PLATFORM_OWNER_TABS = new Set<Tab>")
  })
})
