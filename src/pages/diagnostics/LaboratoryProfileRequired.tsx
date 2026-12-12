import { AlertTriangle, ArrowLeft, FlaskConical } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

import { Button } from '@/components/ui/ds/Button';
import { Card, CardContent } from '@/components/ui/ds/Card';
import { PageHeader } from '@/components/ui/ds/StatCard';

/**
 * Legacy LABORATORY contexts can pre-date the medical/dental role split.
 * Never render one vertical's operations until the active membership identifies it.
 */
export function LaboratoryProfileRequired() {
  const navigate = useNavigate();

  return (
    <main className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
      <PageHeader
        title="Уточните профиль лаборатории"
        subtitle="Организация выбрана, но её рабочее направление пока не определено."
        icon={<FlaskConical size={22} />}
      />

      <Card>
        <CardContent className="space-y-5 p-5 sm:p-6">
          <div className="flex items-start gap-3 rounded-xl border border-warning/25 bg-warning/5 p-4">
            <AlertTriangle size={19} className="mt-0.5 shrink-0 text-warning" />
            <p className="text-sm leading-6 text-txt-secondary">
              Сейчас у организации общий тип «Лаборатория». DentVision не будет открывать медицинские или зуботехнические операции наугад, чтобы вы не попали в чужой рабочий процесс.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <section className="rounded-xl border border-bdr-subtle bg-surface-1 p-4">
              <h2 className="text-sm font-semibold text-txt-primary">Медицинская лаборатория</h2>
              <p className="mt-2 text-sm leading-6 text-txt-secondary">
                Приём биоматериала, исследования, контроль качества, валидация и выпуск результатов.
              </p>
            </section>
            <section className="rounded-xl border border-bdr-subtle bg-surface-1 p-4">
              <h2 className="text-sm font-semibold text-txt-primary">Зуботехническая лаборатория</h2>
              <p className="mt-2 text-sm leading-6 text-txt-secondary">
                Заказы клиник, CAD-проектирование, производство, контроль качества, переделки и выдача работ.
              </p>
            </section>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium text-txt-primary">Что сделать</p>
            <p className="text-sm leading-6 text-txt-secondary">
              Обратитесь к владельцу организации или поддержке DentVision, чтобы подтвердить её профиль и назначить соответствующую рабочую роль. После этого нужный кабинет появится автоматически.
            </p>
          </div>

          <Button variant="secondary" className="min-h-11" onClick={() => navigate('/workspaces')}>
            <ArrowLeft size={15} /> К списку рабочих пространств
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}

export default LaboratoryProfileRequired;
