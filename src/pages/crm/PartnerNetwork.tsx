import { Building2 } from 'lucide-react'
import { Card } from '@/components/ui/ds/Card'
import { PageHeader } from '@/components/ui/ds/StatCard'
import { useAuth } from '@/store/auth.store'
import { PartnerNetworkPanel } from '@/components/partner-network/PartnerNetworkPanel'

export default function PartnerNetworkPage() {
  const { activeWorkspace } = useAuth()
  const scopeType = String(activeWorkspace?.scopeType || '').trim().toUpperCase()
  const organizationId = String(activeWorkspace?.organizationId || '')

  if (scopeType !== 'CLINIC') {
    return (
      <div className="dv-page space-y-4">
        <PageHeader title="Партнёрская сеть" subtitle="Управление отношениями клиники с диагностическими центрами и лабораториями." />
        <Card className="p-5">
          <p className="text-sm text-txt-muted">Для управления партнёрами выберите рабочий контекст клиники.</p>
        </Card>
      </div>
    )
  }

  return (
    <div className="dv-page space-y-4" data-testid="clinic-partner-network-page">
      <PageHeader
        eyebrow="КЛИНИКА · ПАРТНЁРСКАЯ СЕТЬ"
        title="Партнёрская сеть"
        subtitle="Найдите диагностический центр, медицинскую или зуботехническую лабораторию и установите двустороннее сотрудничество."
        icon={<Building2 size={20} />}
      />
      <PartnerNetworkPanel organizationId={organizationId} mode="CLINIC" />
    </div>
  )
}
