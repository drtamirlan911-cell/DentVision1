import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Smile } from 'lucide-react';

import { AnatomicalToothSvg } from '@/components/odontogram/AnatomicalToothSvg';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/ds/Card';
import { EmptyState } from '@/components/ui/ds/EmptyState';
import {
  archTeeth,
  getSurfaceDisplayKey,
  getSurfaceTranslationKey,
  normalizeTooth,
  STATUS_META,
  type Dentition,
  type PatientTeeth,
  type SurfaceKey,
} from '@/lib/odontogram';
import * as api from '@/utils/api';
import { useFormatters, TabLoader, TabError } from '../shared';

const STATUS_TRANSLATION_KEYS: Record<string, string> = {
  healthy: 'healthy',
  caries: 'caries',
  filled: 'filled',
  crown: 'crown',
  implant: 'implant',
  missing: 'missing',
  extracted: 'extracted',
  root: 'root',
  veneer: 'veneer',
  fracture: 'fracture',
  inflammation: 'inflammation',
  endo_ok: 'endo_ok',
  endo_fail: 'endo_fail',
};

function translatedStatus(value: unknown, t: (key: string) => string): string {
  if (typeof value !== 'string' || !value) return t('patientPortal.dentition.notAssessed');
  const key = STATUS_TRANSLATION_KEYS[value];
  if (!key) return value;
  const translation = t(`diagnostics.${key}`);
  return translation === `diagnostics.${key}` ? STATUS_META[value]?.label || value : translation;
}

export function DentitionTab() {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const [dentition, setDentition] = useState<Dentition>('permanent');
  const [selectedTooth, setSelectedTooth] = useState<number | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['pp-medical-history'],
    queryFn: () => api.apiRequest('/api/patient-portal/medical-history'),
  });

  if (isLoading) return <TabLoader />;
  if (isError) return <TabError onRetry={refetch} />;

  const rawTeeth = data?.teeth || data?.medicalHistory?.teeth;
  const teeth = rawTeeth && typeof rawTeeth === 'object' && !Array.isArray(rawTeeth)
    ? rawTeeth as PatientTeeth
    : {};
  if (Object.keys(teeth).length === 0) {
    return (
      <EmptyState
        icon={<Smile size={28} className="text-dv-gold" />}
        title={t('patientPortal.dentition.emptyTitle')}
        description={t('patientPortal.dentition.emptyDescription')}
      />
    );
  }

  const upperTeeth = archTeeth(dentition, true);
  const lowerTeeth = archTeeth(dentition, false);
  const selected = selectedTooth == null
    ? null
    : normalizeTooth(teeth[String(selectedTooth)]);
  const selectedSurfaces = Object.entries(selected?.surfaces || {}).filter(([, value]) => value);
  const findings = Object.values(teeth).filter((raw) => {
    const tooth = normalizeTooth(raw);
    return Boolean(tooth.status && tooth.status !== 'healthy')
      || Object.keys(tooth.surfaces || {}).length > 0;
  }).length;
  const columnStyle = { gridTemplateColumns: `repeat(${upperTeeth.length}, minmax(0, 1fr))` };

  const toothButton = (number: number) => {
    const tooth = normalizeTooth(teeth[String(number)]);
    const isSelected = selectedTooth === number;
    const label = `${t('patientPortal.dentition.tooth')} ${number}: ${translatedStatus(tooth.status, t)}`;
    return (
      <button
        key={number}
        type="button"
        aria-label={label}
        aria-pressed={isSelected}
        onClick={() => setSelectedTooth(number)}
        className="flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-lg border border-transparent px-0.5 py-1 text-txt-muted transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/50"
        data-selected={isSelected ? 'true' : 'false'}
        style={isSelected ? { background: 'var(--color-surface-2, rgba(180, 145, 75, 0.12))', borderColor: 'var(--color-dv-gold, #b8914b)' } : undefined}
      >
        <AnatomicalToothSvg
          toothNumber={number}
          status={tooth.status}
          surfaces={tooth.surfaces}
          selected={isSelected}
          size={32}
          showLabels={false}
          view="occlusal"
        />
        <span className="text-[10px] tabular-nums">{number}</span>
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <Card padding="md">
        <CardHeader>
          <CardTitle>{t('patientPortal.dentition.title')}</CardTitle>
          <p className="text-xs leading-relaxed text-txt-muted">{t('patientPortal.dentition.description')}</p>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex items-center gap-1 rounded-lg border border-bdr-subtle p-1">
              <button
                type="button"
                aria-pressed={dentition === 'permanent'}
                onClick={() => { setDentition('permanent'); setSelectedTooth(null); }}
                className={`min-h-9 rounded-md px-3 text-xs font-medium ${dentition === 'permanent' ? 'bg-surface-2 text-txt-primary' : 'text-txt-muted'}`}
              >
                {t('patientPortal.dentition.permanent')}
              </button>
              <button
                type="button"
                aria-pressed={dentition === 'primary'}
                onClick={() => { setDentition('primary'); setSelectedTooth(null); }}
                className={`min-h-9 rounded-md px-3 text-xs font-medium ${dentition === 'primary' ? 'bg-surface-2 text-txt-primary' : 'text-txt-muted'}`}
              >
                {t('patientPortal.dentition.primary')}
              </button>
            </div>
            <span className="text-xs text-txt-muted">{t('patientPortal.dentition.findings', { count: findings })}</span>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto overscroll-x-contain pb-2">
            <div className="min-w-[680px] space-y-3">
              <div className="grid gap-1" style={columnStyle}>
                {upperTeeth.map(toothButton)}
              </div>
              <div className="border-t border-dashed border-bdr-subtle pt-2">
                <div className="grid gap-1" style={columnStyle}>
                  {lowerTeeth.map(toothButton)}
                </div>
              </div>
            </div>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-txt-muted">{t('patientPortal.dentition.legend')}</p>
        </CardContent>
      </Card>

      <Card padding="md">
        <CardHeader>
          <CardTitle>{selectedTooth == null ? t('patientPortal.dentition.toothDetails') : `${t('patientPortal.dentition.tooth')} ${selectedTooth}`}</CardTitle>
        </CardHeader>
        <CardContent>
          {selectedTooth == null || !selected ? (
            <p className="text-sm text-txt-muted">{t('patientPortal.dentition.selectTooth')}</p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-txt-primary">{t('patientPortal.dentition.status')}</span>
                <span className="rounded-full border border-bdr-subtle px-3 py-1 text-xs text-txt-secondary">
                  {translatedStatus(selected.status, t)}
                </span>
              </div>
              {selected.diagnosis && (
                <div>
                  <p className="text-xs font-semibold text-txt-muted">{t('patientPortal.dentition.diagnosis')}</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-txt-secondary">{selected.diagnosis}</p>
                </div>
              )}
              {selectedSurfaces.length > 0 && (
                <div>
                  <p className="mb-2 text-xs font-semibold text-txt-muted">{t('patientPortal.dentition.surfaces')}</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {selectedSurfaces.map(([surface, value]) => (
                      <div key={surface} className="rounded-lg border border-bdr-subtle p-2">
                        <p className="text-xs font-semibold text-txt-primary">
                          {t(`diagnostics.${getSurfaceTranslationKey(selectedTooth, surface as SurfaceKey)}`)}
                        </p>
                        <p className="mt-1 text-xs text-txt-muted">{translatedStatus(value, t)}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {selected.notes && (
                <div>
                  <p className="text-xs font-semibold text-txt-muted">{t('patientPortal.dentition.note')}</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-txt-secondary">{selected.notes}</p>
                </div>
              )}
              {!selected.status && selectedSurfaces.length === 0 && !selected.diagnosis && !selected.notes && (
                <p className="text-sm text-txt-muted">{t('patientPortal.dentition.notAssessed')}</p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
      <p className="px-1 text-xs leading-relaxed text-txt-muted">{t('patientPortal.dentition.readOnlyNotice')}</p>
    </div>
  );
}

export default DentitionTab;
