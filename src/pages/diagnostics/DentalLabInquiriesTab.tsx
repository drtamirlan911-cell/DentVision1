import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, CheckCircle2, Clock3, Phone, Send } from 'lucide-react';
import { Badge, Button, Card, Skeleton } from '@/components/ui/ds';
import { QueryError } from '@/components/ui/ds/QueryError';
import { getLabPlatformInquiries, updateLabPlatformInquiry, type DentalLabInquiry } from '@/utils/labPlatformApi';

function formatMinor(value: string | null): string {
  return value ? (Number(value) / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₸' : '—';
}
function statusLabel(status: string): string {
  return ({ new: 'Новая', contacted: 'Контакт установлен', quoted: 'Смета подготовлена', declined: 'Отклонена' } as Record<string, string>)[status] || status;
}

function InquiryCard({ inquiry, busy, onContact, onQuote }: {
  inquiry: DentalLabInquiry;
  busy: boolean;
  onContact: () => void;
  onQuote: (amount: string, days: number, note: string) => void;
}) {
  const [amount, setAmount] = useState('');
  const [days, setDays] = useState('5');
  const [note, setNote] = useState('');
  return (
    <Card padding="md" className="space-y-3 border-bdr-subtle">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><h3 className="text-sm font-semibold text-txt-primary">{inquiry.practiceName}</h3><p className="mt-1 text-xs text-txt-muted">{inquiry.contactName}{inquiry.doctorName ? ' · врач: ' + inquiry.doctorName : ''}</p></div>
        <Badge variant={inquiry.status === 'quoted' ? 'success' : inquiry.status === 'declined' ? 'error' : 'outline'}>{statusLabel(inquiry.status)}</Badge>
      </div>
      <div className="grid gap-2 text-xs sm:grid-cols-2">
        <p className="flex items-center gap-2 text-txt-secondary"><Phone size={13} /> {inquiry.contactPhone}</p>
        {inquiry.contactEmail && <p className="text-txt-secondary">{inquiry.contactEmail}</p>}
        {inquiry.branchName && <p className="flex items-center gap-2 text-txt-secondary"><Building2 size={13} /> {inquiry.branchName}</p>}
        {inquiry.serviceName && <p className="text-txt-secondary">Услуга: {inquiry.serviceName}</p>}
        {inquiry.requestedMaterial && <p className="text-txt-secondary">Материал: {inquiry.requestedMaterial}</p>}
        <p className="text-txt-secondary">Количество: {inquiry.quantity}</p>
        {inquiry.requestedDueDate && <p className="text-txt-secondary">Желаемый срок: {new Date(inquiry.requestedDueDate).toLocaleDateString('ru-RU')}</p>}
      </div>
      <div className="rounded-xl bg-surface-1 p-3"><p className="text-[11px] font-semibold text-txt-muted">Техническое описание</p><p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-txt-secondary">{inquiry.specification}</p></div>
      {inquiry.status === 'new' && <Button size="sm" variant="secondary" disabled={busy} loading={busy} onClick={onContact}>Связались с практикой</Button>}
      {inquiry.status === 'contacted' && (
        <div className="grid gap-2 rounded-xl border border-bdr-subtle p-3 md:grid-cols-[1fr_130px]">
          <label className="space-y-1 text-xs text-txt-secondary"><span>Предложение, ₸</span><input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" placeholder="Например, 45000" className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm" /></label>
          <label className="space-y-1 text-xs text-txt-secondary"><span>Срок, дней</span><input type="number" min="1" max="365" value={days} onChange={(event) => setDays(event.target.value)} className="min-h-10 w-full rounded-lg border border-bdr-subtle bg-surface-1 px-3 text-sm" /></label>
          <label className="space-y-1 text-xs text-txt-secondary md:col-span-2"><span>Комментарий к предложению (необязательно)</span><textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} rows={2} className="w-full rounded-lg border border-bdr-subtle bg-surface-1 p-2 text-sm" /></label>
          <div className="md:col-span-2"><Button size="sm" loading={busy} disabled={busy || !amount.trim() || !/^\d+(\.\d{1,2})?$/.test(amount.trim()) || !Number.isInteger(Number(days)) || Number(days) < 1 || Number(days) > 365} onClick={() => onQuote(amount.trim(), Number(days), note)} icon={<Send size={14} />}>Сохранить смету</Button></div>
          <p className="text-xs leading-5 text-txt-muted md:col-span-2">Смета фиксируется в DentVision. Автоматическая отправка предложения клиенту пока не подключена — свяжитесь с практикой по указанным контактам.</p>
        </div>
      )}
      {inquiry.status === 'quoted' && (
        <div className="rounded-xl border border-dv-gold/20 bg-surface-1 p-3 text-xs">
          <p className="font-semibold text-txt-primary">Предложение: {formatMinor(inquiry.quotedAmountMinor)}</p>
          <p className="mt-1 text-txt-muted">Срок выполнения: {inquiry.quotedTurnaroundDays || '—'} дн.</p>
          {inquiry.quoteNote && <p className="mt-2 text-txt-secondary">{inquiry.quoteNote}</p>}
        </div>
      )}
      <p className="flex items-center gap-2 text-[11px] text-txt-muted"><Clock3 size={12} /> {new Date(inquiry.createdAt).toLocaleString('ru-RU')}</p>
    </Card>
  );
}

export default function DentalLabInquiriesTab({ cacheScope }: { cacheScope: string }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['lab-platform', cacheScope, 'inquiries'],
    queryFn: getLabPlatformInquiries,
    refetchInterval: 30_000,
  });
  const mutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Parameters<typeof updateLabPlatformInquiry>[1] }) => updateLabPlatformInquiry(id, body),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['lab-platform', cacheScope, 'inquiries'] }); },
  });
  return (
    <div className="space-y-4">
      <Card padding="md" className="border-dv-gold/20">
        <h2 className="text-sm font-semibold text-txt-primary">Новые клиенты лаборатории</h2>
        <p className="mt-1 text-xs leading-5 text-txt-muted">Здесь находятся запросы от стоматологических практик, которые пришли напрямую через публичный каталог DentVision, без направления клиники-партнёра.</p>
      </Card>
      {query.isLoading ? <div className="grid gap-3 md:grid-cols-2"><Skeleton className="h-56 rounded-2xl" /><Skeleton className="h-56 rounded-2xl" /></div>
        : query.isError ? <QueryError what="прямые обращения лаборатории" onRetry={() => void query.refetch()} />
        : query.data?.length
          ? <div className="grid gap-3 xl:grid-cols-2">{query.data.map((item) => <InquiryCard key={item.id} inquiry={item} busy={mutation.isPending} onContact={() => mutation.mutate({ id: item.id, body: { status: 'contacted' } })} onQuote={(amount, days, note) => mutation.mutate({ id: item.id, body: { status: 'quoted', quotedAmountTenge: amount, quotedTurnaroundDays: days, quoteNote: note } })} />)}</div>
          : <Card padding="lg"><div className="flex min-h-32 flex-col items-center justify-center text-center"><CheckCircle2 size={28} className="opacity-20" /><p className="mt-3 text-sm text-txt-muted">Пока нет новых прямых запросов.</p><p className="mt-1 max-w-xl text-xs text-txt-muted">Ссылка на публичную страницу лабораторий: /dental-labs/discover. Добавьте её на сайт и в коммерческие материалы лаборатории.</p></div></Card>}
    </div>
  );
}
