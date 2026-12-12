import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { HeartPulse } from 'lucide-react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/ds/Card';
import { EmptyState } from '@/components/ui/ds/EmptyState';
import * as api from '@/utils/api';
import { useFormatters, TabLoader, TabError } from '../shared';

type HistoryRecord = Record<string, unknown>;

const FIELD_TRANSLATIONS: Record<string, string> = {
  allergies: 'allergies',
  chronicDiseases: 'chronicDiseases',
  medications: 'medications',
  surgeries: 'surgeries',
  pastSurgeries: 'surgeries',
  complaints: 'complaints',
  anamnesis: 'anamnesis',
  bloodType: 'bloodType',
  conditions: 'conditions',
  notes: 'other',
  other: 'other',
  additionalInfo: 'other',
};

const HIDDEN_KEYS = new Set([
  'id', 'patientId', 'clinicId', 'branchId', 'userId',
  'createdAt', 'updatedAt', 'source', 'category', 'tags', 'teeth',
]);

function readableLabel(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^./, (char) => char.toUpperCase());
}

function displayValue(value: unknown, depth = 0): string | null {
  if (value == null) return null;
  if (typeof value === 'string') return value.trim() || null;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (depth >= 3) return null;

  if (Array.isArray(value)) {
    const parts = value.map((item) => displayValue(item, depth + 1)).filter(Boolean);
    return parts.length ? parts.join('; ') : null;
  }

  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !HIDDEN_KEYS.has(key))
      .map(([key, item]) => {
        const text = displayValue(item, depth + 1);
        return text ? `${readableLabel(key)}: ${text}` : null;
      })
      .filter(Boolean);
    return entries.length ? entries.join('; ') : null;
  }

  return null;
}

export function MedicalHistoryTab() {
  const { t } = useTranslation();
  const fmt = useFormatters();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['pp-medical-history'],
    queryFn: () => api.apiRequest('/api/patient-portal/medical-history'),
  });

  if (isLoading) return <TabLoader />;
  if (isError) return <TabError onRetry={refetch} />;

  const history = data?.medicalHistory as HistoryRecord | null | undefined;
  const clinicNotes = typeof data?.clinicNotes === 'string' ? data.clinicNotes.trim() : '';
  const hasHistory = Boolean(history && typeof history === 'object' && !Array.isArray(history));
  if (!hasHistory && !clinicNotes) {
    return (
      <EmptyState
        icon={<HeartPulse size={28} className="text-dv-gold" />}
        title={t('patientPortal.empty.medicalHistory')}
        description={t('patientPortal.empty.medicalHistory_desc')}
      />
    );
  }

  const entries = (hasHistory ? Object.entries(history as HistoryRecord) : [])
    .filter(([key]) => !HIDDEN_KEYS.has(key))
    .map(([key, value]) => {
      const text = displayValue(value);
      if (!text) return null;
      const translationKey = FIELD_TRANSLATIONS[key];
      const label = translationKey
        ? t(`patientPortal.medicalHistory.fields.${translationKey}`)
        : readableLabel(key);
      return { key, label, text };
    })
    .filter((entry): entry is { key: string; label: string; text: string } => Boolean(entry));

  if (!clinicNotes && entries.length === 0) {
    return (
      <EmptyState
        icon={<HeartPulse size={28} className="text-dv-gold" />}
        title={t('patientPortal.empty.medicalHistory')}
        description={t('patientPortal.empty.medicalHistory_desc')}
      />
    );
  }

  return (
    <div className="space-y-3">
      <Card padding="md">
        <CardHeader>
          <CardTitle>{t('patientPortal.medicalHistory.title')}</CardTitle>
          {data?.updatedAt && (
            <p className="text-xs text-txt-muted">
              {t('patientPortal.medicalHistory.updated')}: {fmt.dateShort(data.updatedAt)}
            </p>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {clinicNotes && (
            <section className="rounded-xl border border-dv-gold/20 bg-dv-gold/5 p-3">
              <h3 className="text-sm font-semibold text-txt-primary">{t('patientPortal.medicalHistory.clinicNotes')}</h3>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-txt-secondary">{clinicNotes}</p>
            </section>
          )}
          {entries.map((entry) => (
            <section key={entry.key} className="border-b border-bdr-subtle pb-3 last:border-0 last:pb-0">
              <h3 className="text-sm font-semibold text-txt-primary">{entry.label}</h3>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-txt-secondary">{entry.text}</p>
            </section>
          ))}
        </CardContent>
      </Card>
      <p className="px-1 text-xs leading-relaxed text-txt-muted">
        {t('patientPortal.medicalHistory.note')}
      </p>
    </div>
  );
}

export default MedicalHistoryTab;
