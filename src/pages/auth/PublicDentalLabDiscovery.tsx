import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, MapPin, Phone, Search, Send } from 'lucide-react';
import { Button, Card, Skeleton } from '@/components/ui/ds';
import { API_URL } from '@/utils/apiOrigin';

type PublicService = {
  id: string; code: string; name: string; category: string;
  description: string | null; material: string | null; defaultPrice: number; turnaroundDays: number;
};
type PublicBranch = { id: string; name: string; city: string | null; address: string | null; isDefault: boolean };
type PublicDentalLab = {
  id: string; name: string; city: string | null; address: string | null; phone: string | null;
  branches: PublicBranch[]; defaultBranchId: string | null; services: PublicService[];
};

const PUBLIC_DENTAL_LAB_DISCOVERY_PATH = '/api/public/dental-labs/discover';
const PUBLIC_DENTAL_LAB_QUOTE_REQUEST_PATH = '/api/public/dental-labs/:labId/quote-requests';

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(API_URL + path, {
    ...init,
    headers: { ...(init?.headers || {}), ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.error || 'Не удалось выполнить запрос');
  return payload.data as T;
}

export default function PublicDentalLabDiscovery() {
  const navigate = useNavigate();
  const [labs, setLabs] = useState<PublicDentalLab[]>([]);
  const [query, setQuery] = useState('');
  const [city, setCity] = useState('');
  const [loading, setLoading] = useState(true);
  const [catalogError, setCatalogError] = useState('');
  const [selectedLab, setSelectedLab] = useState<PublicDentalLab | null>(null);
  const [serviceId, setServiceId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [practiceName, setPracticeName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [requestedMaterial, setRequestedMaterial] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [requestedDueDate, setRequestedDueDate] = useState('');
  const [specification, setSpecification] = useState('');
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [created, setCreated] = useState<{ id: string; labName: string } | null>(null);

  const loadCatalog = useCallback(async (nextQuery: string, nextCity: string) => {
    setLoading(true);
    setCatalogError('');
    try {
      const params = new URLSearchParams();
      if (nextQuery.trim()) params.set('q', nextQuery.trim());
      if (nextCity.trim()) params.set('city', nextCity.trim());
      const data = await api<{ labs: PublicDentalLab[] }>(PUBLIC_DENTAL_LAB_DISCOVERY_PATH + '?' + params.toString());
      setLabs(data.labs || []);
    } catch (error) {
      setCatalogError(error instanceof Error ? error.message : 'Каталог временно недоступен');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadCatalog('', ''); }, [loadCatalog]);

  const chooseLab = (lab: PublicDentalLab, selectedServiceId = '') => {
    setSelectedLab(lab);
    setServiceId(selectedServiceId);
    setBranchId(lab.defaultBranchId || (lab.branches.length === 1 ? lab.branches[0].id : ''));
    setPracticeName('');
    setContactName('');
    setContactPhone('');
    setContactEmail('');
    setDoctorName('');
    setRequestedMaterial('');
    setQuantity('1');
    setRequestedDueDate('');
    setSpecification('');
    setPrivacyAccepted(false);
    setSubmitError('');
    setCreated(null);
  };

  const submitRequest = async () => {
    if (!selectedLab || practiceName.trim().length < 2 || contactName.trim().length < 2
      || !contactPhone.trim() || specification.trim().length < 5 || !privacyAccepted
      || (selectedLab.branches.length > 0 && !branchId)) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      const quoteRequestPath = PUBLIC_DENTAL_LAB_QUOTE_REQUEST_PATH.replace(':labId', encodeURIComponent(selectedLab.id));
      const data = await api<{ id: string; labName: string }>(quoteRequestPath, {
        method: 'POST',
        body: JSON.stringify({
          practiceName, contactName, contactPhone, contactEmail, doctorName,
          serviceId, branchId, requestedMaterial, quantity: Number(quantity),
          requestedDueDate, specification, privacyNoticeAccepted: true,
        }),
      });
      setCreated(data);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Не удалось отправить запрос');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedService = selectedLab?.services.find((service) => service.id === serviceId);

  return (
    <main className="min-h-[100dvh] bg-surface-0 text-txt-primary">
      <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-10">
        <header className="flex items-center justify-between gap-3">
          <button type="button" onClick={() => navigate('/')} className="min-h-11 text-left">
            <span className="block text-[20px] leading-6 tracking-[-0.02em]">DentVision</span>
            <span className="block text-[10px] leading-3 text-dv-gold">Dental laboratories</span>
          </button>
          <Button variant="ghost" className="min-h-11" onClick={() => navigate('/diagnostics/discover')}>Диагностические центры</Button>
        </header>

        <section className="mt-12 max-w-3xl">
          <div className="flex items-center gap-2 text-xs font-medium text-dv-gold"><Activity size={15} /> Зуботехнические лаборатории</div>
          <h1 className="mt-4 text-4xl font-normal tracking-[-0.035em] md:text-6xl">Закажите расчёт напрямую у лаборатории</h1>
          <p className="mt-4 text-sm leading-6 text-txt-secondary md:text-base">
            Найдите лабораторию, выберите услугу и отправьте запрос от своей стоматологической практики.
            Клиника-посредник или направление от партнёра DentVision не требуются.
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
              <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && loadCatalog(query, city)} placeholder="Лаборатория или услуга" className="min-h-12 w-full rounded-xl border border-bdr-subtle bg-surface-1 pl-9 pr-3 text-sm" />
            </label>
            <Button variant="primary" className="min-h-12" onClick={() => loadCatalog(query, city)} icon={<Search size={15} />}>Найти</Button>
          </div>
        </Card>

        {catalogError ? <Card padding="lg" className="mt-6"><p className="text-sm text-txt-muted">{catalogError}</p></Card>
          : loading ? <div className="mt-6 grid gap-4 md:grid-cols-2"><Skeleton className="h-52 rounded-2xl" /><Skeleton className="h-52 rounded-2xl" /></div>
          : labs.length === 0 ? <Card padding="lg" className="mt-6"><div className="flex min-h-36 flex-col items-center justify-center text-center"><Activity size={34} className="opacity-20" /><p className="mt-3 text-sm text-txt-muted">Пока нет опубликованных зуботехнических лабораторий.</p></div></Card>
          : <div className="mt-6 grid gap-4 md:grid-cols-2">{labs.map((lab) => (
            <Card key={lab.id} padding="md" className="h-full border-bdr-subtle">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><h2 className="truncate text-base font-semibold">{lab.name}</h2><p className="mt-1 text-xs text-txt-muted"><MapPin size={12} className="inline" /> {lab.city || 'Город не указан'}{lab.address ? ' · ' + lab.address : ''}</p></div>
                {lab.phone && <span className="shrink-0 text-xs text-txt-muted"><Phone size={12} className="inline" /> {lab.phone}</span>}
              </div>
              <div className="mt-4 space-y-2">
                {lab.services.slice(0, 12).map((service) => (
                  <div key={service.id} className="flex items-center justify-between gap-3 rounded-xl border border-bdr-subtle bg-surface-1 px-3 py-3">
                    <div className="min-w-0"><p className="truncate text-sm font-medium">{service.name}</p><p className="mt-0.5 text-xs text-txt-muted">{service.category} · ориентир {service.defaultPrice.toLocaleString('ru-RU')} ₸ · {service.turnaroundDays} дн.</p></div>
                    <Button variant="ghost" className="min-h-9 shrink-0 px-3" onClick={() => chooseLab(lab, service.id)}>Запросить</Button>
                  </div>
                ))}
                {lab.services.length === 0 && <p className="text-xs text-txt-muted">Публичный прайс пока не опубликован; можно запросить индивидуальный расчёт.</p>}
              </div>
              <div className="mt-4 flex items-center justify-between gap-3"><p className="text-xs text-txt-muted">{lab.branches.length ? lab.branches.length + ' филиал(а/ов)' : 'Работаем по согласованию'}</p><Button size="sm" variant="secondary" onClick={() => chooseLab(lab)}>Индивидуальный запрос</Button></div>
            </Card>
          ))}</div>}

        {selectedLab && (
          <Card padding="lg" className="mt-8 border-dv-gold/30">
            <div className="flex items-start justify-between gap-3">
              <div><h2 className="text-lg font-semibold">Запросить расчёт</h2><p className="mt-1 text-xs text-txt-muted">{selectedLab.name}{selectedService ? ' · ' + selectedService.name : ' · индивидуальная работа'}</p></div>
              <button type="button" className="min-h-9 text-xs text-txt-muted underline" onClick={() => setSelectedLab(null)}>Закрыть</button>
            </div>
            {created ? (
              <div className="mt-5 rounded-xl border border-bdr-subtle bg-surface-1 p-4">
                <p className="text-sm font-semibold">Запрос отправлен</p>
                <p className="mt-1 text-xs leading-5 text-txt-muted">Лаборатория получила обращение от вашей практики и свяжется по указанным контактам. Номер запроса:</p>
                <p className="mt-3 break-all font-mono text-sm">{created.id}</p>
              </div>
            ) : (
              <div className="mt-5 grid gap-3 md:grid-cols-2">
                {selectedLab.branches.length > 0 && <label className="space-y-1 text-xs text-txt-secondary md:col-span-2"><span>Филиал лаборатории</span><select value={branchId} onChange={(event) => setBranchId(event.target.value)} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm"><option value="">Выберите филиал</option>{selectedLab.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}{branch.city ? ' · ' + branch.city : ''}</option>)}</select></label>}
                <label className="space-y-1 text-xs text-txt-secondary"><span>Стоматологическая практика</span><input value={practiceName} onChange={(event) => setPracticeName(event.target.value)} maxLength={160} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm" /></label>
                <label className="space-y-1 text-xs text-txt-secondary"><span>Контактное лицо</span><input value={contactName} onChange={(event) => setContactName(event.target.value)} maxLength={120} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm" /></label>
                <label className="space-y-1 text-xs text-txt-secondary"><span>Телефон</span><input value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} maxLength={32} placeholder="+7 7XX XXX XX XX" className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm" /></label>
                <label className="space-y-1 text-xs text-txt-secondary"><span>Email (необязательно)</span><input type="email" value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} maxLength={254} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm" /></label>
                <label className="space-y-1 text-xs text-txt-secondary"><span>Врач (необязательно)</span><input value={doctorName} onChange={(event) => setDoctorName(event.target.value)} maxLength={120} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm" /></label>
                <label className="space-y-1 text-xs text-txt-secondary"><span>Услуга из каталога</span><select value={serviceId} onChange={(event) => setServiceId(event.target.value)} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm"><option value="">Индивидуальная работа</option>{selectedLab.services.map((service) => <option key={service.id} value={service.id}>{service.name} · {service.defaultPrice.toLocaleString('ru-RU')} ₸</option>)}</select></label>
                <label className="space-y-1 text-xs text-txt-secondary"><span>Материал (необязательно)</span><input value={requestedMaterial} onChange={(event) => setRequestedMaterial(event.target.value)} maxLength={100} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm" /></label>
                <label className="space-y-1 text-xs text-txt-secondary"><span>Количество работ</span><input type="number" min="1" max="500" step="1" value={quantity} onChange={(event) => setQuantity(event.target.value)} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm" /></label>
                <label className="space-y-1 text-xs text-txt-secondary"><span>Желаемый срок (необязательно)</span><input type="date" value={requestedDueDate} onChange={(event) => setRequestedDueDate(event.target.value)} className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm" /></label>
                <label className="space-y-1 text-xs text-txt-secondary md:col-span-2"><span>Описание работы и технические требования</span><textarea value={specification} onChange={(event) => setSpecification(event.target.value)} maxLength={2000} rows={4} className="w-full rounded-xl border border-bdr-subtle bg-surface-1 p-3 text-sm" placeholder="Опишите конструкцию, материал, количество единиц и требования к изготовлению." /></label>
                <div className="rounded-xl border border-bdr-subtle bg-surface-1 p-3 text-xs leading-5 text-txt-muted md:col-span-2">Не указывайте ФИО пациентов, ИИН, телефоны, диагнозы, фотографии лица или другие персональные и медицинские данные пациента. На этом этапе передаётся только коммерческий запрос от практики.</div>
                <label className="flex min-h-11 items-center gap-3 text-xs text-txt-secondary md:col-span-2"><input type="checkbox" checked={privacyAccepted} onChange={(event) => setPrivacyAccepted(event.target.checked)} className="h-9 w-9 min-h-9 min-w-9 shrink-0" /><span className="leading-6">Я принимаю <a href="/privacy" className="underline">политику конфиденциальности</a> и разрешаю передать контактные данные выбранной лаборатории для ответа на запрос.</span></label>
                {submitError && <p className="text-xs text-red-400 md:col-span-2">{submitError}</p>}
                <div className="md:col-span-2"><Button variant="primary" loading={submitting} disabled={submitting || practiceName.trim().length < 2 || contactName.trim().length < 2 || !contactPhone.trim() || specification.trim().length < 5 || !privacyAccepted || (selectedLab.branches.length > 0 && !branchId)} onClick={submitRequest} icon={<Send size={15} />}>Отправить запрос на расчёт</Button></div>
                <p className="text-xs text-txt-ghost md:col-span-2">Это коммерческий запрос, а не производственный или медицинский заказ. Производство начнётся после согласования условий и оформления отдельного заказа между практикой и лабораторией.</p>
              </div>
            )}
          </Card>
        )}
      </div>
    </main>
  );
}
