import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ShoppingBag, Truck, CreditCard, ArrowLeft, Building2 } from 'lucide-react';
import { tg } from '../../utils/constants';
import * as api from '../../utils/api';
import { useCart } from '@/store/cart.store';
import { useAuth } from '@/store/auth.store';
import { useToast } from '../../components/ui/ds/Toast';
import { Button } from '../../components/ui/ds/Button';
import { Card, CardContent } from '../../components/ui/ds/Card';
import { Input } from '../../components/ui/ds/Input';
import { PageHeader } from '../../components/ui/ds/StatCard';
import { EmptyState } from '../../components/ui/ds/EmptyState';
import { PaymentQrPanel } from '@/components/payments/PaymentQrPanel';
import { extractPaymentQrUrl } from '@/utils/paymentQr';
import EcosystemContextBridge from '@/components/ecosystem/EcosystemContextBridge';
import { useEcosystemUrlContext } from '@/hooks/useEcosystemUrlContext';
import { withEcosystemContext } from '@/config/ecosystemContextLink';

const PLATFORM_DELIVERY_FREE_FROM = 50000;
const PLATFORM_DELIVERY_COST = 2500;

function money(n: number) {
  try { return tg(n, 'KZT'); } catch { return `${Math.round(n).toLocaleString('ru-RU')} ₸`; }
}

export default function ShopCheckout() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const context = useEcosystemUrlContext();
  const { cart, cartTotal, clearCart } = useCart();
  const { user, activeClinic } = useAuth();
  const toast = useToast();
  const [submitting, setSubmitting] = useState(false);
  const [quote, setQuote] = useState<any>(null);
  const [pendingPay, setPendingPay] = useState<any>(null);
  const [payStatus, setPayStatus] = useState<'pending' | 'paid'>('pending');
  const [confirming, setConfirming] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [form, setForm] = useState({ contactName: user?.name || '', phone: user?.phone || '', delivery_city: '', delivery_address: '', delivery_method: 'courier', payment_method: 'qr', buyFor: 'self' as 'self' | 'clinic', notes: '' });
  const [deliveryZonesBySupplier, setDeliveryZonesBySupplier] = useState<Record<string, any[]>>({});
  const [selectedDeliveryZoneIds, setSelectedDeliveryZoneIds] = useState<Record<string, string>>({});
  const [supplierNames, setSupplierNames] = useState<Record<string, string>>({});
  const ordersPath = withEcosystemContext('/shop/orders', context);
  const shopPath = withEcosystemContext('/shop', context);

  const supplierIds = useMemo(
    () => [...new Set(cart.map((item) => String(item.supplierId || '').trim()).filter(Boolean))].sort(),
    [cart],
  );
  const supplierKey = supplierIds.join('|');
  const platformSubtotal = useMemo(
    () => cart.filter((item) => !item.supplierId).reduce((sum, item) => sum + item.price * item.qty, 0),
    [cart],
  );

  useEffect(() => {
    let cancelled = false;
    api.getShopSuppliers().then((rows: any[]) => {
      if (cancelled) return;
      setSupplierNames(Object.fromEntries((Array.isArray(rows) ? rows : []).map((row) => [String(row.id), String(row.name || 'Поставщик')])));
    }).catch(() => {
      if (!cancelled) setSupplierNames({});
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const activeSupplierIds = supplierKey ? supplierKey.split('|') : [];
    if (activeSupplierIds.length === 0) {
      setDeliveryZonesBySupplier({});
      setSelectedDeliveryZoneIds({});
      return () => { cancelled = true; };
    }
    setDeliveryZonesBySupplier({});
    setSelectedDeliveryZoneIds({});

    Promise.all(activeSupplierIds.map(async (supplierId) => ({
      supplierId,
      zones: await api.getDeliveryZones(supplierId),
    }))).then((results) => {
      if (cancelled) return;
      const next = Object.fromEntries(results.map((result) => [result.supplierId, Array.isArray(result.zones) ? result.zones : []]));
      setDeliveryZonesBySupplier(next);
      setSelectedDeliveryZoneIds((previous) => {
        const selection: Record<string, string> = {};
        for (const supplierId of activeSupplierIds) {
          const selected = previous[supplierId];
          if (selected && next[supplierId]?.some((zone: any) => zone.id === selected)) selection[supplierId] = selected;
        }
        return selection;
      });
    }).catch(() => {
      if (!cancelled) {
        setDeliveryZonesBySupplier({});
        setSelectedDeliveryZoneIds({});
      }
    });
    return () => { cancelled = true; };
  }, [supplierKey]);
  useEffect(() => { if (!user || cart.length === 0) return; let cancelled = false; (async () => { try { const data = await api.quoteDentCash({ lines: cart.map((i) => ({ productId: i.id, name: i.name, priceTenge: i.price, qty: i.qty, supplierId: i.supplierId || undefined, category: i.category || undefined, ownBrand: i.ownBrand })) }); if (!cancelled) setQuote(data); } catch { if (!cancelled) setQuote(null); } })(); return () => { cancelled = true; }; }, [user, cart]);
  const stopPoll = useCallback(() => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } }, []);
  const finishPaid = useCallback((orderId?: string, orderTotal?: number, earn?: number) => { stopPoll(); clearCart(); setPendingPay(null); toast.success(earn ? `Оплата прошла! Кэшбэк ~${Math.round(earn).toLocaleString('ru-RU')} ₸ после доставки` : 'Оплата прошла, заказ оформлен!'); navigate(ordersPath, { state: { successOrderId: orderId, total: orderTotal } }); }, [clearCart, navigate, ordersPath, stopPoll, toast]);
  const checkPayment = useCallback(async (paymentId: string, silent = false) => { try { const status = await api.getPayment(paymentId); if (status?.status === 'paid') { setPayStatus('paid'); finishPaid(pendingPay?.orderId, pendingPay?.total, pendingPay?.earn); return; } if (!silent) toast.info('Оплата ещё не подтверждена'); } catch { if (!silent) toast.error('Не удалось проверить оплату'); } }, [finishPaid, pendingPay?.earn, pendingPay?.orderId, pendingPay?.total, toast]);
  useEffect(() => { if (!pendingPay?.payment?.id || payStatus === 'paid') return; pollRef.current = setInterval(() => { void checkPayment(pendingPay.payment.id, true); }, 5000); return stopPoll; }, [pendingPay?.payment?.id, payStatus, checkPayment, stopPoll]);
  const supplierDeliveryRows = supplierIds.map((supplierId) => {
    const supplierSubtotal = cart
      .filter((item) => String(item.supplierId || '') === supplierId)
      .reduce((sum, item) => sum + item.price * item.qty, 0);
    const normalizedCity = form.delivery_city.trim().toLocaleLowerCase('ru-RU');
    const zone = (deliveryZonesBySupplier[supplierId] || []).find((item: any) => (
      item.id === selectedDeliveryZoneIds[supplierId]
      && Array.isArray(item.cities)
      && item.cities.some((coveredCity: unknown) => typeof coveredCity === 'string' && coveredCity.trim().toLocaleLowerCase('ru-RU') === normalizedCity)
    ));
    const free = Boolean(zone && zone.freeFrom != null && supplierSubtotal >= Number(zone.freeFrom));
    return {
      supplierId,
      name: supplierNames[supplierId] || 'Поставщик',
      supplierSubtotal,
      zone,
      cost: !zone || free ? 0 : Number(zone.cost),
    };
  });
  const platformDeliveryCost = form.delivery_method === 'self' || platformSubtotal <= 0
    ? 0
    : platformSubtotal >= PLATFORM_DELIVERY_FREE_FROM ? 0 : PLATFORM_DELIVERY_COST;
  const deliveryQuotedCost = form.delivery_method === 'self'
    ? 0
    : supplierDeliveryRows.reduce((sum, row) => sum + row.cost, 0) + platformDeliveryCost;
  const deliverySetupReady = form.delivery_method === 'self'
    || (
      form.delivery_city.trim().length >= 2
      && form.delivery_address.trim().length >= 5
      && supplierDeliveryRows.every((row) => Boolean(row.zone))
    );
  // Delivery tariffs are estimates only until seller funding, payout and
  // refund reconciliation are supported for mixed-supplier orders.
  const payable = cartTotal;
  const spendTenge = 0;
  const total = Math.max(0, payable - spendTenge);
  const earnPreview = Number(quote?.earnTenge || 0);
  const canBuyForClinic = !!activeClinic;

  if (cart.length === 0 && !pendingPay) return <div className="p-6"><EmptyState icon={<ShoppingBag size={36} />} title="Корзина пуста" description="Добавьте товары из каталога, чтобы оформить заказ" action={<Button variant="primary" className="min-h-11" onClick={() => navigate(shopPath)}>В каталог</Button>} /></div>;
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm(prev => ({ ...prev, [k]: e.target.value }));
  const handleSubmit = async () => {
    if (!user) { toast.error('Необходимо войти в систему'); return; }
    if (form.delivery_method !== 'self') {
      if (!form.delivery_city.trim()) { toast.error('Укажите город доставки'); return; }
      if (!form.delivery_address.trim()) { toast.error('Укажите адрес доставки'); return; }
      const missingSupplier = supplierDeliveryRows.find((row) => !row.zone);
      if (missingSupplier) { toast.error(`Выберите тариф доставки поставщика «${missingSupplier.name}» для города ${form.delivery_city}`); return; }
    }
    if (!activeClinic?.id && form.buyFor === 'clinic') { toast.error('Выберите клинику для заказа'); return; }
    setSubmitting(true);
    try {
      const res = await api.createShopOrder({
        clinic_id: activeClinic?.id || null,
        items: cart.map((item) => ({ product_id: item.id, quantity: item.qty })),
        delivery_address: form.delivery_method === 'self' ? null : form.delivery_address,
        delivery_city: form.delivery_method === 'self' ? null : form.delivery_city,
        delivery_method: form.delivery_method,
        delivery_zone_ids: selectedDeliveryZoneIds,
        payment_method: form.payment_method,
        notes: form.notes,
        recipient_name: form.contactName,
        recipient_phone: form.phone,
        dentCashTenge: spendTenge > 0 ? spendTenge : undefined,
        total,
      });
      const earn = res?.dentCashEarnPendingTenge;
      if (res?.requiresPayment && res?.payment?.id) {
        const qr = extractPaymentQrUrl(res.payment);
        setPendingPay({ payment: { ...res.payment, qr: qr || res.payment.qr }, orderId: res.id, total: res.total, earn });
        setPayStatus('pending');
        toast.success(qr ? 'Заказ создан — отсканируйте QR ниже' : 'Заказ создан — завершите оплату ниже');
        return;
      }
      clearCart();
      toast.success(earn ? `Заказ оформлен! Кэшбэк ~${Math.round(earn).toLocaleString('ru-RU')} ₸ после доставки` : 'Заказ оформлен!');
      navigate(ordersPath, { state: { successOrderId: res.id, total: res.total } });
    } catch (error: any) {
      toast.error(error?.message || 'Не удалось оформить заказ');
    } finally {
      setSubmitting(false);
    }
  };
  const confirmPay = async () => { if (!pendingPay?.payment?.id) return; setConfirming(true); try { const res = await api.confirmPayment(pendingPay.payment.id); if (res?.status === 'paid' || res?.settled || res?.alreadyPaid) { setPayStatus('paid'); finishPaid(pendingPay.orderId, pendingPay.total, pendingPay.earn); } else toast.info('Оплата ещё не подтверждена'); } catch (e: any) { toast.error(e?.message || 'Оплата не подтверждена'); } finally { setConfirming(false); } };
  return <div className="p-6 w-full max-w-full overflow-x-hidden mx-auto sm:max-w-[900px]">
    <button onClick={() => navigate(shopPath)} className="flex min-h-9 items-center gap-1 rounded-lg px-2 bg-transparent border-none text-dv-gold cursor-pointer font-inherit text-xs mb-3"><ArrowLeft size={14} /> Назад в каталог</button>
    <PageHeader title="Оформление заказа" subtitle="Проверьте данные и подтвердите заказ" icon={<ShoppingBag size={22} />} />
    {(context.patientId || context.caseId || context.branchId || context.organizationId) && <div className="mt-4"><EcosystemContextBridge patientId={context.patientId} caseId={context.caseId} branchId={context.branchId} organizationId={context.organizationId} /></div>}
    {pendingPay?.payment && <PaymentQrPanel className="mt-5" payment={pendingPay.payment} title="Оплата заказа" amount={Number(pendingPay.total || 0)} busy={confirming} onConfirm={confirmPay} onCancel={() => { stopPoll(); setPendingPay(null); }} hint="Откройте оплату по QR, оплатите, затем нажмите «Проверить оплату». В демо-среде кнопка завершает оплату сразу." />}
    <div className="grid grid-cols-1 md:grid-cols-5 gap-5 mt-5">
      <div className="md:col-span-3 space-y-4"><Card><CardContent><h3 className="text-sm font-bold text-txt-primary m-0 mb-3 flex items-center gap-2"><Truck size={16} className="text-dv-gold" /> Данные доставки</h3><div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"><Input label="Контактное лицо" value={form.contactName} onChange={set('contactName')} placeholder="Имя" className="min-h-11" /><Input label="Телефон" value={form.phone} onChange={set('phone')} placeholder="+7..." className="min-h-11" /></div>{form.delivery_method !== 'self' && <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <Input label="Город доставки" value={form.delivery_city} onChange={set('delivery_city')} placeholder="Например, Алматы" className="min-h-11" />
          <Input label="Адрес доставки" value={form.delivery_address} onChange={set('delivery_address')} placeholder="Улица, дом, квартира" className="min-h-11" />
        </div>}
        <div className="mt-3"><label className="text-xs text-txt-muted mb-1.5 block">Купить для</label><div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><button type="button" onClick={() => setForm(f => ({ ...f, buyFor: 'self' }))} className={`flex items-center gap-2 px-3 py-2.5 rounded-lg border text-sm transition-all min-h-11 ${form.buyFor === 'self' ? 'border-dv-gold/60 bg-dv-gold/10 text-dv-gold' : 'border-bdr-subtle bg-surface-1 text-txt-muted'}`}><ShoppingBag size={15} /> Для себя</button><button type="button" disabled={!canBuyForClinic} onClick={() => setForm(f => ({ ...f, buyFor: 'clinic' }))} className={`flex items-center gap-2 px-3 py-2.5 rounded-lg border text-sm transition-all disabled:opacity-40 disabled:cursor-not-allowed min-h-11 ${form.buyFor === 'clinic' ? 'border-dv-gold/60 bg-dv-gold/10 text-dv-gold' : 'border-bdr-subtle bg-surface-1 text-txt-muted'}`}><Building2 size={15} /> {activeClinic ? activeClinic.name : 'Для клиники'}</button></div></div><div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-2.5">
          <div><label className="text-xs text-txt-muted mb-1 block">Способ доставки</label><select className="dv-select min-h-11" value={form.delivery_method} onChange={(event) => setForm((current) => ({ ...current, delivery_method: event.target.value }))}><option value="courier">Курьер</option><option value="self">Самовывоз</option><option value="post">Почта</option></select></div>
          <div><label className="text-xs text-txt-muted mb-1 block">Оплата</label><select className="dv-select min-h-11" value={form.payment_method} onChange={set('payment_method')}><option value="qr">Kaspi QR</option><option value="card">Картой онлайн</option><option value="cash">Наличными при получении</option></select></div>
        </div>
        {form.delivery_method === 'self' ? <p className="mt-2 rounded-lg bg-surface-2 p-3 text-xs text-txt-muted">Самовывоз: адрес и время получения каждый поставщик подтвердит отдельно. Стоимость доставки не начисляется.</p> : <div className="mt-3 space-y-3">
          {supplierIds.map((supplierId) => {
            const normalizedCity = form.delivery_city.trim().toLocaleLowerCase('ru-RU');
            const zones = (deliveryZonesBySupplier[supplierId] || []).filter((zone: any) => (
              normalizedCity
              && Array.isArray(zone.cities)
              && zone.cities.some((coveredCity: unknown) => typeof coveredCity === 'string' && coveredCity.trim().toLocaleLowerCase('ru-RU') === normalizedCity)
            ));
            const supplierSubtotal = cart.filter((item) => String(item.supplierId || '') === supplierId).reduce((sum, item) => sum + item.price * item.qty, 0);
            return <div key={supplierId} className="rounded-xl border border-bdr-subtle p-3">
              <label className="text-xs font-semibold text-txt-primary mb-1.5 block">{supplierNames[supplierId] || 'Поставщик'} — тариф доставки</label>
              <select className="dv-select min-h-11 w-full" value={selectedDeliveryZoneIds[supplierId] || ''} disabled={!form.delivery_city.trim()} onChange={(event) => setSelectedDeliveryZoneIds((current) => ({ ...current, [supplierId]: event.target.value }))}>
                <option value="">{!form.delivery_city.trim() ? 'Сначала укажите город' : zones.length ? 'Выберите зону доставки' : 'Тариф для этого города не настроен'}</option>
                {zones.map((zone: any) => {
                  const free = zone.freeFrom != null && supplierSubtotal >= Number(zone.freeFrom);
                  return <option key={zone.id} value={zone.id}>{zone.name} — {free ? 'Бесплатно' : `${Number(zone.cost).toLocaleString('ru-RU')} ₸`}{zone.estimatedDays ? ` · ${zone.estimatedDays} дн.` : ''}</option>;
                })}
              </select>
              {form.delivery_city.trim() && zones.length === 0 && <p className="mt-1.5 text-xs text-warning">Поставщик не настроил тариф для этого города. Выберите самовывоз или свяжитесь с продавцом.</p>}
            </div>;
          })}
          {platformSubtotal > 0 && <p className="text-xs text-txt-muted">Для товаров DentVision предварительная оценка доставки рассчитывается отдельно и пока не включена в оплату.</p>}
        </div>}
        <div className="mt-2.5"><label className="text-xs text-txt-muted mb-1 block">Комментарий</label><textarea value={form.notes} onChange={set('notes')} rows={2} placeholder="Примечание к заказу" className="!rounded-lg min-h-11" /></div></CardContent></Card></div>
      <div className="md:col-span-2"><motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}><Card><CardContent><h3 className="text-sm font-bold text-txt-primary m-0 mb-3">Ваш заказ</h3><div className="space-y-2.5 max-h-[260px] overflow-y-auto">{cart.map(i => <div key={i.id} className="flex justify-between gap-2 text-xs"><span className="text-txt-secondary truncate">{i.name} <span className="text-txt-muted">×{i.qty}</span></span><span className="text-txt-primary font-semibold shrink-0">{money(i.price * i.qty)}</span></div>)}</div><div className="border-t border-bdr-subtle mt-3 pt-3 space-y-1.5 text-xs"><div className="flex justify-between"><span className="text-txt-muted">Товары:</span><span className="text-txt-primary">{money(cartTotal)}</span></div><div className="flex justify-between"><span className="text-txt-muted">Доставка (предварительно):</span><span className="text-txt-primary">{form.delivery_method === 'self' ? 'Самовывоз' : deliveryQuotedCost === 0 ? 'Бесплатно по тарифу' : money(deliveryQuotedCost)}</span></div><div role="note" aria-label="Условия оплаты доставки" className="rounded-xl border border-warning/30 bg-warning/5 p-3 text-sm leading-5 text-txt-primary">
              <strong className="block">Доставка не входит в сумму оплаты сейчас.</strong>
              <span className="mt-1 block text-txt-secondary">Показана предварительная оценка. Окончательная стоимость и условия доставки согласуются с продавцами отдельно; в текущий платёж входит только стоимость товаров.</span>
            </div><div className="rounded-lg border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-2 space-y-1">{!user ? <p className="text-emerald-200/90">Войдите, чтобы копить и списывать кэшбэк DentCash</p> : quote ? <><div className="flex justify-between text-emerald-300"><span>Кэшбэк после доставки:</span><span>+{money(earnPreview)}</span></div><div className="flex justify-between text-txt-secondary"><span>Баланс DentCash:</span><span>{money(Number(quote.balanceTenge || 0))}</span></div><p className="text-[10px] text-txt-muted">Списание DentCash для заказов магазина временно отключено до завершения сверки выплат и возвратов поставщикам. Начисление кэшбэка сохраняется.</p></> : <p className="text-txt-muted">Считаем кэшбэк…</p>}</div><div className="flex justify-between text-sm font-bold pt-1.5 border-t border-bdr-subtle"><span className="text-txt-primary">К оплате сейчас (товары, без доставки):</span><span className="text-dv-gold">{money(total)}</span></div></div><a href="/returns" target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-11 items-center text-xs font-medium text-dv-gold underline underline-offset-2">Ознакомиться с условиями возврата и подачи претензии</a><Button variant="primary" size="lg" className="w-full mt-4 flex items-center justify-center gap-2 min-h-11" disabled={submitting || !deliverySetupReady} onClick={handleSubmit}>{submitting ? 'Оформляем...' : <><CreditCard size={16} /> Подтвердить заказ</>}</Button></CardContent></Card></motion.div></div>
    </div>
  </div>;
}
