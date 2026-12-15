import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, ClipboardList, Copy, MapPin, Phone, Search } from 'lucide-react';
import { Button, Card, Skeleton } from '@/components/ui/ds';
import { API_URL } from '@/utils/apiOrigin';

type PublicLabTest = {
  id: string;
  name: string;
  category: string | null;
  description: string | null;
  price: number | null;
  turnaroundHr: number | null;
  preparationInstructions: string | null;
};
type PublicLab = {
  id: string;
  name: string;
  city: string | null;
  address: string | null;
  phone: string | null;
  defaultBranchId: string | null;
  branches: Array<{ id: string; name: string; city: string | null; address: string | null; isDefault: boolean }>;
  tests: PublicLabTest[];
};
type IntakeStatus = {
  status: string;
  createdAt: string;
  testName: string;
  labName: string;
  orderStatus?: string | null;
  resultsAvailable?: boolean;
  results?: Array<{ name: string; result: string | null; unit: string | null; referenceRange: string | null; flag: string | null; resultText: string | null }>;
  verifiedAt?: string | null;
  interpretation?: string | null;
};
const statusLabel: Record<string, string> = {
  pending: 'Заявка принята. Лаборатория ещё не связалась с вами.',
  contacted: 'Лаборатория связалась с вами.',
  converted: 'Заказ оформлен. Лаборатория выполняет исследование.',
  rejected: 'Лаборатория не приняла заявку.',
  cancelled: 'Заявка отменена.',
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}/api/public${path}`, {
    ...init,
    headers: { ...(init?.headers || {}), ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || 'Не удалось выполнить запрос');
  return payload.data as T;
}

export default function PublicMedicalLabDiscovery() {
  const navigate = useNavigate();
  const [labs, setLabs] = useState<PublicLab[]>([]);
  const [query, setQuery] = useState('');
  const [city, setCity] = useState('');
  const [loading, setLoading] = useState(true);
  const [catalogError, setCatalogError] = useState('');
  const [selected, setSelected] = useState<{ lab: PublicLab; test: PublicLabTest } | null>(null);
  const [branchId, setBranchId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [created, setCreated] = useState<{ id: string; labName: string; testName: string; price: number; statusAccessToken: string } | null>(null);
  const [trackId, setTrackId] = useState('');
  const [trackPhone, setTrackPhone] = useState('');
  const [trackAccessToken, setTrackAccessToken] = useState('');
  const [tokenCopied, setTokenCopied] = useState(false);
  const [tracking, setTracking] = useState<IntakeStatus | null>(null);
  const [trackError, setTrackError] = useState('');

  const loadCatalog = useCallback(async (nextQuery: string, nextCity: string) => {
    setLoading(true);
    setCatalogError('');
    try {
      const params = new URLSearchParams();
      if (nextQuery.trim()) params.set('q', nextQuery.trim());
      if (nextCity.trim()) params.set('city', nextCity.trim());
      const data = await api<{ labs: PublicLab[] }>(`/medical-labs/discover?${params.toString()}`);
      setLabs(data.labs || []);
    } catch (error) {
      setCatalogError(error instanceof Error ? error.message : 'Каталог временно недоступен');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadCatalog('', ''); }, [loadCatalog]);

  const chooseTest = (lab: PublicLab, test: PublicLabTest) => {
    setSelected({ lab, test });
    setBranchId(lab.defaultBranchId || (lab.branches.length === 1 ? lab.branches[0].id : ''));
    setCustomerName('');
    setCustomerPhone('');
    setPrivacyAccepted(false);
    setCreated(null);
    setTrackAccessToken('');
    setTokenCopied(false);
    setSubmitError('');
  };

  const submitRequest = async () => {
    if (!selected || !branchId || customerName.trim().length < 2 || !customerPhone.trim() || !privacyAccepted) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      const data = await api<{ id: string; labName: string; testName: string; price: number; statusAccessToken: string }>('/medical-labs/direct-intakes', {
        method: 'POST',
        body: JSON.stringify({
          labId: selected.lab.id,
          testId: selected.test.id,
          branchId,
          customerName,
          customerPhone,
          privacyNoticeAccepted: true,
        }),
      });
      setCreated(data);
      setTrackId(data.id);
      setTrackPhone(customerPhone);
      setTrackAccessToken(data.statusAccessToken);
      setTokenCopied(false);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Не удалось отправить заявку');
    } finally {
      setSubmitting(false);
    }
  };

  const checkStatus = async () => {
    setTracking(null);
    setTrackError('');
    try {
      const data = await api<IntakeStatus>(`/medical-labs/direct-intakes/${encodeURIComponent(trackId)}/status`, {
        method: 'POST',
        body: JSON.stringify({ phone: trackPhone, accessToken: trackAccessToken }),
      });
      setTracking(data);
    } catch (error) {
      setTrackError(error instanceof Error ? error.message : 'Заявка не найдена');
    }
  };

  const copyStatusToken = async () => {
    if (!created?.statusAccessToken) return;
    try {
      await navigator.clipboard.writeText(created.statusAccessToken);
      setTokenCopied(true);
    } catch {
      setTokenCopied(false);
    }
  };
  return (
    <main className="min-h-[100dvh] bg-surface-0 text-txt-primary">
      <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-10">
        <header className="flex items-center justify-between gap-3">
          <button type="button" onClick={() => navigate('/')} className="min-h-11 text-left">
            <span className="block text-[20px] leading-6 tracking-[-0.02em]">DentVision</span>
            <span className="block text-[10px] leading-3 text-dv-gold">Medical laboratories</span>
          </button>
          <Button variant="ghost" className="min-h-11" onClick={() => navigate('/diagnostics/discover')}>Диагностические центры</Button>
        </header>

        <section className="mt-12 max-w-3xl">
          <div className="flex items-center gap-2 text-xs font-medium text-dv-gold"><Activity size={15} /> Медицинские лаборатории</div>
          <h1 className="mt-4 text-4xl font-normal tracking-[-0.035em] md:text-6xl">Найдите лабораторию и анализ</h1>
          <p className="mt-4 text-sm leading-6 text-txt-secondary md:text-base">
            Выберите опубликованную лабораторию, анализ и филиал. Вы обращаетесь напрямую к лаборатории, без направления клиники.
            Перед оформлением медицинского заказа сотрудник проверит личность и клинические условия.
          </p>
        </section>

        <Card padding="md" className="mt-8 border-bdr-subtle">
          <div className="grid gap-3 md:grid-cols-[1fr_1.5fr_auto]">
            <label className="relative">
              <MapPin size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-txt-muted" />
              <input value={city} onChange={(event) => setCity(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && loadCatalog(query, city)} placeholder="Город" className="min-h-12 w-full rounded-xl border border-bdr-subtle bg-surface-1 pl-9 pr-3 text-sm" />
            </label>
            <label className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-txt-muted" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && loadCatalog(query, city)} placeholder="Анализ или лаборатория" className="min-h-12 w-full rounded-xl border border-bdr-subtle bg-surface-1 pl-9 pr-3 text-sm" />
            </label>
            <Button variant="primary" className="min-h-12" onClick={() => loadCatalog(query, city)} icon={<Search size={15} />}>Найти</Button>
          </div>
        </Card>

        {catalogError ? <Card padding="lg" className="mt-6"><p className="text-sm text-txt-muted">{catalogError}</p></Card>
          : loading ? <div className="mt-6 grid gap-4 md:grid-cols-2"><Skeleton className="h-52 rounded-2xl" /><Skeleton className="h-52 rounded-2xl" /></div>
          : labs.length === 0 ? <Card padding="lg" className="mt-6"><div className="flex min-h-36 flex-col items-center justify-center text-center"><Activity size={34} className="opacity-20" /><p className="mt-3 text-sm text-txt-muted">Опубликованных лабораторий с доступными самостоятельными анализами пока нет.</p></div></Card>
          : <div className="mt-6 grid gap-4 md:grid-cols-2">{labs.map((lab) => (
            <Card key={lab.id} padding="md" className="h-full border-bdr-subtle">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><h2 className="truncate text-base font-semibold">{lab.name}</h2><p className="mt-1 text-xs text-txt-muted"><MapPin size={12} className="inline" /> {lab.city || 'Город не указан'}{lab.address ? ` · ${lab.address}` : ''}</p></div>
                {lab.phone && <span className="shrink-0 text-xs text-txt-muted"><Phone size={12} className="inline" /> {lab.phone}</span>}
              </div>
              <div className="mt-4 space-y-2">{lab.tests.slice(0, 10).map((test) => (
                <div key={test.id} className="flex items-center justify-between gap-3 rounded-xl border border-bdr-subtle bg-surface-1 px-3 py-3">
                  <div className="min-w-0"><p className="truncate text-sm font-medium">{test.name}</p><p className="mt-0.5 text-xs text-txt-muted">{test.category || 'Анализ'}{test.turnaroundHr ? ` · ${test.turnaroundHr} ч` : ''}</p></div>
                  <div className="flex shrink-0 items-center gap-2"><span className="text-sm font-semibold">{test.price != null ? `${Number(test.price).toLocaleString('ru-RU')} ₸` : 'Цена уточняется'}</span><Button variant="ghost" className="min-h-9 px-3" onClick={() => chooseTest(lab, test)}>Оставить заявку</Button></div>
                </div>
              ))}</div>
              <p className="mt-4 text-xs text-txt-muted">{lab.branches.length} филиал(а/ов) доступны для обращения</p>
            </Card>
          ))}</div>}

        {selected && (
          <Card padding="lg" className="mt-8 border-dv-gold/30">
            <div className="flex items-start justify-between gap-3">
              <div><h2 className="text-lg font-semibold">Заявка напрямую в лабораторию</h2><p className="mt-1 text-xs text-txt-muted">{selected.lab.name} · {selected.test.name} · {selected.test.price != null ? `${selected.test.price.toLocaleString('ru-RU')} ₸` : 'Цена уточняется'}</p></div>
              <button type="button" className="text-xs text-txt-muted underline" onClick={() => setSelected(null)}>Закрыть</button>
            </div>
            {created ? (
              <div className="mt-5 rounded-xl border border-bdr-subtle bg-surface-1 p-4">
                <p className="text-sm font-semibold">Обращение отправлено</p>
                <p className="mt-1 text-xs text-txt-muted">Сотрудник лаборатории свяжется с вами. Для дальнейшего доступа к статусу и выпущенному результату сохраните номер заявки и секретный ключ. Ключ показывается только при создании заявки.</p>
                <p className="mt-3 text-[10px] text-txt-muted">Номер заявки</p>
                <p className="break-all font-mono text-sm">{created.id}</p>
                <div className="mt-3 rounded-lg border border-dv-gold/30 bg-surface-0 p-3">
                  <p className="text-[10px] font-semibold text-dv-gold">Секретный ключ доступа</p>
                  <p className="mt-1 break-all font-mono text-xs">{created.statusAccessToken}</p>
                  <Button variant="secondary" className="mt-2 min-h-10" onClick={() => void copyStatusToken()}>
                    <Copy size={14} className="mr-2" />{tokenCopied ? 'Ключ скопирован' : 'Скопировать ключ'}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-5 grid gap-3 md:grid-cols-2">
                <label className="space-y-1 text-xs text-txt-secondary"><span>ФИО</span><input value={customerName} onChange={(event) => setCustomerName(event.target.value)} maxLength={160} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm" /></label>
                <label className="space-y-1 text-xs text-txt-secondary"><span>Телефон</span><input value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} maxLength={32} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm" placeholder="+7 7XX XXX XX XX" /></label>
                <label className="space-y-1 text-xs text-txt-secondary md:col-span-2"><span>Филиал</span><select value={branchId} onChange={(event) => setBranchId(event.target.value)} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm"><option value="">Выберите филиал</option>{selected.lab.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}{branch.city ? ` · ${branch.city}` : ''}</option>)}</select></label>
                {selected.test.preparationInstructions && <div className="rounded-xl border border-bdr-subtle bg-surface-1 p-3 text-xs text-txt-secondary md:col-span-2"><p className="font-semibold">Подготовка к анализу</p><p className="mt-1">{selected.test.preparationInstructions}</p></div>}
                <label className="flex min-h-11 items-center gap-3 text-xs text-txt-secondary md:col-span-2"><input type="checkbox" checked={privacyAccepted} onChange={(event) => setPrivacyAccepted(event.target.checked)} className="h-9 w-9 min-h-9 min-w-9 shrink-0" /><span className="leading-6">Я ознакомлен(а) с уведомлением об обработке персональных данных и разрешаю передать имя и телефон выбранной лаборатории для связи по этой заявке.</span></label>
                {submitError && <p className="text-xs text-red-400 md:col-span-2">{submitError}</p>}
                <div className="md:col-span-2"><Button variant="primary" disabled={submitting || !branchId || customerName.trim().length < 2 || !customerPhone.trim() || !privacyAccepted} onClick={submitRequest}>{submitting ? 'Отправляем…' : 'Отправить обращение'}</Button></div>
                <p className="text-xs text-txt-ghost md:col-span-2">Обращение не является назначением врача. Лаборатория проверит клиническую допустимость, личность и подготовку до оформления медицинского заказа.</p>
              </div>
            )}
          </Card>
        )}

        <Card padding="md" className="mt-8 border-bdr-subtle">
          <div className="flex items-start gap-3"><ClipboardList size={18} className="mt-0.5 text-dv-gold" /><div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold">Проверить обращение</h2>
            <p className="mt-1 text-xs text-txt-muted">Введите номер заявки, тот же телефон и сохранённый секретный ключ. Результаты появятся только после проверки и выпуска лабораторией.</p>
            <div className="mt-3 grid gap-2 md:grid-cols-2">
              <input value={trackId} onChange={(event) => setTrackId(event.target.value)} placeholder="Номер заявки" className="min-h-11 rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm" />
              <input value={trackPhone} onChange={(event) => setTrackPhone(event.target.value)} placeholder="Телефон" className="min-h-11 rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm" />
              <input value={trackAccessToken} onChange={(event) => setTrackAccessToken(event.target.value)} placeholder="Секретный ключ доступа" className="min-h-11 rounded-xl border border-bdr-subtle bg-surface-1 px-3 font-mono text-xs md:col-span-2" />
              <Button variant="secondary" className="min-h-11 md:col-span-2" disabled={!trackId.trim() || !trackPhone.trim() || !trackAccessToken.trim()} onClick={checkStatus}>Проверить статус и результат</Button>
            </div>
            {trackError && <p className="mt-2 text-xs text-red-400">{trackError}</p>}
            {tracking && <div className="mt-3 rounded-xl border border-bdr-subtle bg-surface-1 p-3 text-sm">
              <p className="font-medium">{tracking.labName} · {tracking.testName}</p>
              <p className="mt-1 text-xs text-txt-muted">{statusLabel[tracking.status] || 'Статус обновлён'} · {new Date(tracking.createdAt).toLocaleString('ru-RU')}</p>
              {tracking.orderStatus && <p className="mt-2 text-xs text-txt-secondary">Статус лабораторного заказа: {tracking.orderStatus}</p>}
              {tracking.resultsAvailable && <div className="mt-4 space-y-3 border-t border-bdr-subtle pt-3">
                <p className="text-sm font-semibold">Верифицированные результаты</p>
                {(tracking.results || []).map((result, index) => (
                  <div key={index} className="rounded-lg border border-bdr-subtle bg-surface-0 p-3">
                    <p className="text-xs font-semibold">{result.name}</p>
                    <p className="mt-1 text-base">{result.resultText || result.result || '—'}{result.unit ? ` ${result.unit}` : ''}</p>
                    {result.referenceRange && <p className="mt-1 text-[10px] text-txt-muted">Референсный диапазон: {result.referenceRange}</p>}
                    {result.flag && <p className="mt-1 text-[10px] text-txt-muted">Маркер: {result.flag}</p>}
                  </div>
                ))}
                {tracking.interpretation && <div className="rounded-lg border border-bdr-subtle bg-surface-0 p-3"><p className="text-xs font-semibold">Заключение лаборатории</p><p className="mt-1 whitespace-pre-wrap text-sm">{tracking.interpretation}</p></div>}
                <p className="text-[10px] text-txt-muted">Результаты опубликованы после контроля качества и верификации. Интерпретацию и дальнейшие решения обсудите с лечащим врачом.</p>
              </div>}
              {!tracking.resultsAvailable && tracking.orderStatus === 'verified' && <p className="mt-2 text-xs text-txt-muted">Лаборатория завершает проверку полного набора результатов.</p>}
            </div>}
          </div></div>
        </Card>
      </div>
    </main>
  );
}