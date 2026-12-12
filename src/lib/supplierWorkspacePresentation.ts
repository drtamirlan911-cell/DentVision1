const STATUS_LABELS: Readonly<Record<string, string>> = {
  PENDING: 'На проверке',
  DOCUMENTS_REVIEW: 'Проверка документов',
  VERIFIED: 'Проверен',
  OFFICIAL_PARTNER: 'Официальный партнёр',
  SUSPENDED: 'Приостановлен',
};

function normalizeSupplierStatus(status: string | null | undefined): string {
  return String(status || '').trim().toUpperCase();
}

export function getSupplierVerificationStatusLabel(status: string | null | undefined): string {
  const raw = String(status || '').trim();
  if (!raw) return 'Статус не указан';
  return STATUS_LABELS[normalizeSupplierStatus(status)] || raw;
}

export function isSupplierVerificationApproved(status: string | null | undefined): boolean {
  const normalized = normalizeSupplierStatus(status);
  return normalized === 'VERIFIED' || normalized === 'OFFICIAL_PARTNER';
}
