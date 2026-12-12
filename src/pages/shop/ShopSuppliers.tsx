import React, { useState, useEffect } from 'react';
import { CardSkeleton } from '@/components/ui/ds';
import { motion } from 'framer-motion';
import { Truck, MapPin, Phone, Globe, Star } from 'lucide-react';
import * as api from '../../utils/api';
import { Card, CardContent } from '../../components/ui/ds/Card';
import { EmptyState } from '../../components/ui/ds/EmptyState';
import { PageHeader } from '../../components/ui/ds/StatCard';

interface Supplier {
  id: string;
  name: string;
  country?: string;
  city?: string;
  phone?: string;
  email?: string;
  website?: string;
  rating?: number | null;
  reviewCount?: number | null;
  deliveryDays?: number | null;
  deliveryCost?: number | null;
}

export default function ShopSuppliers() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(false);

    api.getShopSuppliers()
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
  }, [reloadKey]);

  if (loading) return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">{Array.from({ length: 6 }).map((_, i) => <CardSkeleton key={i} />)}</div>
  );

  return (
    <div className="p-6 w-full max-w-full overflow-x-hidden mx-auto sm:max-w-[900px]">
      <PageHeader title="Поставщики" subtitle="Партнёры Магазина" icon={<Truck size={22} />} />

      {loadError ? (
        <div role="alert" className="mt-5 rounded-xl border border-warning/30 bg-warning/5 p-4 text-sm text-txt-secondary">
          <p>Не удалось загрузить список поставщиков. Проверьте соединение и повторите попытку.</p>
          <button type="button" onClick={() => setReloadKey((value) => value + 1)} className="mt-3 min-h-11 rounded-lg px-4 font-semibold text-dv-gold hover:bg-dv-gold/10">
            Повторить
          </button>
        </div>
      ) : suppliers.length === 0 ? (
        <EmptyState icon={<Truck size={36} />} title="Поставщики не найдены" description="Здесь появятся продавцы, которые опубликовали товары в Магазине." />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-5">
          {suppliers.map((supplier, index) => {
            const hasDeliveryTerms = supplier.deliveryDays != null || supplier.deliveryCost != null;
            return (
              <motion.div key={supplier.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index * 0.04, 0.4) }}>
                <Card hover>
                  <CardContent>
                    <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                      <h3 className="text-sm font-bold text-txt-primary m-0">{supplier.name}</h3>
                      {supplier.rating != null && Number.isFinite(supplier.rating) && (
                        <span className="flex items-center gap-0.5 text-xs text-dv-gold">
                          <Star size={12} className="fill-dv-gold" />
                          {supplier.rating.toFixed(1)}
                          {supplier.reviewCount != null && supplier.reviewCount > 0 && <span className="ml-1 text-txt-muted">({supplier.reviewCount})</span>}
                        </span>
                      )}
                    </div>
                    <div className="space-y-1.5 text-xs text-txt-secondary">
                      {(supplier.city || supplier.country) && (
                        <p className="flex items-center gap-1.5"><MapPin size={12} /> {[supplier.city, supplier.country].filter(Boolean).join(', ')}</p>
                      )}
                      {supplier.phone && <p className="flex items-center gap-1.5"><Phone size={12} /> {supplier.phone}</p>}
                      {supplier.website && <p className="flex items-center gap-1.5 break-all"><Globe size={12} /> {supplier.website}</p>}
                      <p className="flex items-center gap-1.5">
                        <Truck size={12} />
                        {hasDeliveryTerms
                          ? `Доставка: ${supplier.deliveryDays != null ? `${supplier.deliveryDays} дн.` : 'срок не указан'} · ${supplier.deliveryCost != null ? (supplier.deliveryCost === 0 ? 'бесплатно' : `${supplier.deliveryCost.toLocaleString()} ₸`) : 'стоимость не указана'}`
                          : 'Тариф и срок доставки поставщиком пока не указаны'}
                      </p>
                    </div>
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
