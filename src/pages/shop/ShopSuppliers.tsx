import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { CardSkeleton } from '@/components/ui/ds';
import { motion } from 'framer-motion';
import { Truck, MapPin, Phone, Mail, Star, Search, Store, Package, ArrowRight } from 'lucide-react';
import * as api from '../../utils/api';
import { Card, CardContent } from '../../components/ui/ds/Card';
import { EmptyState } from '../../components/ui/ds/EmptyState';
import { PageHeader } from '../../components/ui/ds/StatCard';

interface Supplier {
  id: string;
  name: string;
  city?: string;
  phone?: string;
  email?: string;
  logo?: string;
  description?: string;
  returnPolicy?: string;
  minOrderPrice?: number | null;
  rating?: number | null;
  reviewCount?: number | null;
  productCount?: number;
  deliveryZones?: Array<{
    name: string;
    cities: string[];
    cost: number | null;
    freeFrom: number | null;
    estimatedDays: number | null;
  }>;
}

function formatMoney(value: number): string {
  return `${Math.round(value).toLocaleString('ru-RU')} ₸`;
}

export default function ShopSuppliers() {
  const navigate = useNavigate();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState('');
  const [activeSearch, setActiveSearch] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(false);

    api.getShopSuppliers(activeSearch ? { search: activeSearch } : {})
      .then((data: Supplier[]) => {
        if (!cancelled) setSuppliers(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (cancelled) return;
        setSuppliers([]);
        setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [activeSearch, reloadKey]);

  const openStorefront = (supplier: Supplier) => {
    const params = new URLSearchParams({
      supplierId: supplier.id,
      supplierName: supplier.name,
    });
    navigate(`/shop?${params.toString()}`);
  };

  return (
    <div className="mx-auto w-full max-w-full overflow-x-hidden p-4 sm:p-6 sm:max-w-[1000px]">
      <PageHeader title="Поставщики" subtitle="Независимые магазины и партнёры DentVision" icon={<Truck size={22} />} />

      <form
        className="mt-5 flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          setActiveSearch(search.trim());
        }}
      >
        <label className="sr-only" htmlFor="supplier-directory-search">Поиск поставщика</label>
        <div className="relative min-w-0 flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-txt-muted" />
          <input
            id="supplier-directory-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Название компании"
            className="min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-2 py-2 pl-10 pr-3 text-sm text-txt-primary outline-none focus:border-dv-gold/50"
          />
        </div>
        <button type="submit" className="min-h-11 rounded-xl bg-dv-gold px-5 text-sm font-semibold text-dv-gold-on">
          Найти
        </button>
        {activeSearch && (
          <button
            type="button"
            className="min-h-11 rounded-xl border border-bdr-subtle px-4 text-sm text-txt-secondary"
            onClick={() => { setSearch(''); setActiveSearch(''); }}
          >
            Сбросить
          </button>
        )}
      </form>

      {loading ? (
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => <CardSkeleton key={index} />)}
        </div>
      ) : loadError ? (
        <div role="alert" className="mt-5 rounded-xl border border-warning/30 bg-warning/5 p-4 text-sm text-txt-secondary">
          <p>Не удалось загрузить список поставщиков. Проверьте соединение и повторите попытку.</p>
          <button type="button" onClick={() => setReloadKey((value) => value + 1)} className="mt-3 min-h-11 rounded-lg px-4 font-semibold text-dv-gold hover:bg-dv-gold/10">
            Повторить
          </button>
        </div>
      ) : suppliers.length === 0 ? (
        <div className="mt-5">
          <EmptyState
            icon={<Truck size={36} />}
            title={activeSearch ? "По запросу ничего не найдено" : "Поставщики пока не опубликованы"}
            description={activeSearch
              ? "Измените запрос или сбросьте поиск."
              : "Здесь появятся компании с подтверждённым статусом и опубликованным ассортиментом."}
          />
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {suppliers.map((supplier, index) => {
            const deliveryZones = Array.isArray(supplier.deliveryZones) ? supplier.deliveryZones : [];
            return (
              <motion.div key={supplier.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index * 0.04, 0.35) }}>
                <Card hover>
                  <CardContent className="flex h-full flex-col gap-3 p-4">
                    <div className="flex items-start gap-3">
                      {supplier.logo ? (
                        <img src={supplier.logo} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-xl border border-bdr-subtle bg-surface-2 object-contain" />
                      ) : (
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-dv-gold/10 text-dv-gold">
                          <Store size={21} />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-bold text-txt-primary">{supplier.name}</h3>
                        {supplier.city && <p className="mt-1 flex items-center gap-1 text-xs text-txt-muted"><MapPin size={12} />{supplier.city}</p>}
                        {supplier.rating != null && Number.isFinite(supplier.rating) && (
                          <p className="mt-1 flex items-center gap-1 text-xs text-dv-gold">
                            <Star size={12} className="fill-dv-gold" />
                            {supplier.rating.toFixed(1)}
                            {supplier.reviewCount != null && supplier.reviewCount > 0 && <span className="text-txt-muted">({supplier.reviewCount})</span>}
                          </p>
                        )}
                      </div>
                    </div>

                    {supplier.description && <p className="line-clamp-3 text-xs leading-relaxed text-txt-secondary">{supplier.description}</p>}

                    <div className="space-y-1.5 text-xs text-txt-secondary">
                      {supplier.phone && <a href={`tel:${supplier.phone}`} className="flex min-h-11 items-center gap-2 rounded-lg px-1 py-1 break-all hover:text-dv-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/60"><Phone size={12} />{supplier.phone}</a>}
                      {supplier.email && <a href={`mailto:${supplier.email}`} className="flex min-h-11 items-center gap-2 rounded-lg px-1 py-1 break-all hover:text-dv-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-dv-gold/60"><Mail size={12} />{supplier.email}</a>}
                      {(supplier.productCount ?? 0) > 0 && <p className="flex items-center gap-2"><Package size={12} />{supplier.productCount} товаров опубликовано</p>}
                      {supplier.minOrderPrice != null && supplier.minOrderPrice > 0 && <p>Минимальный заказ: {formatMoney(supplier.minOrderPrice)}</p>}
                      {supplier.returnPolicy && <p className="line-clamp-2 text-txt-muted">Возврат: {supplier.returnPolicy}</p>}
                    </div>

                    <div className="border-t border-bdr-subtle pt-3">
                      <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-txt-primary">
                        <Truck size={12} /> Условия доставки
                      </p>
                      {deliveryZones.length === 0 ? (
                        <p className="text-xs text-txt-muted">Поставщик пока не настроил зоны доставки.</p>
                      ) : (
                        <div className="space-y-2">
                          {deliveryZones.slice(0, 3).map((zone, zoneIndex) => (
                            <div key={`${supplier.id}-delivery-${zoneIndex}`} className="rounded-lg bg-surface-2 p-2.5">
                              <p className="text-xs font-semibold text-txt-primary">{zone.name}</p>
                              <p className="mt-1 flex items-start gap-1.5 text-xs text-txt-muted">
                                <MapPin size={11} className="mt-0.5 shrink-0" />
                                {zone.cities.length ? zone.cities.join(', ') : 'Города не указаны'}
                              </p>
                              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-txt-secondary">
                                <span>{zone.cost == null ? 'Тариф уточняется' : zone.cost === 0 ? 'Бесплатно' : formatMoney(zone.cost)}</span>
                                {zone.freeFrom != null && <span>Бесплатно от {formatMoney(zone.freeFrom)}</span>}
                                {zone.estimatedDays != null && <span>{zone.estimatedDays} дн.</span>}
                              </div>
                            </div>
                          ))}
                          {deliveryZones.length > 3 && <p className="text-[11px] text-txt-muted">И ещё {deliveryZones.length - 3} зон</p>}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => openStorefront(supplier)}
                      className="mt-auto flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-dv-gold px-4 text-sm font-semibold text-dv-gold-on transition-opacity hover:opacity-90"
                    >
                      Открыть каталог <ArrowRight size={15} />
                    </button>
                  </CardContent>
                </Card>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
