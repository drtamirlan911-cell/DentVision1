import React, { useState, useEffect, useMemo } from 'react';
import { ListSkeleton } from '@/components/ui/ds';
import { useAuth } from '@/store/auth.store';
import { Shield, Search, RefreshCw, Clock, User as UserIcon, Download, ChevronLeft, ChevronRight } from 'lucide-react';
import * as api from '../utils/api';
import { Card } from '../components/ui/ds/Card';
import { Button } from '../components/ui/ds/Button';
import { Badge } from '../components/ui/ds/Badge';
import { EmptyState } from '../components/ui/ds/EmptyState';
import { PageHeader } from '../components/ui/ds/StatCard';
import type { AuditLogEntry } from '../types';

const ACTION_LABELS: Record<string, { l: string; v: string }> = {
  create_patient: { l: 'Создал пациента', v: 'success' },
  update_patient: { l: 'Обновил пациента', v: 'info' },
  upsert_patient: { l: 'Изменил пациента', v: 'info' },
  delete_patient: { l: 'Удалил пациента', v: 'error' },
  create_visit: { l: 'Добавил посещение', v: 'gold' },
  upsert_visit: { l: 'Обновил посещение', v: 'gold' },
  upsert_appointment: { l: 'Записал приём', v: 'info' },
  delete_appointment: { l: 'Отменил приём', v: 'error' },
  upsert_receipt: { l: 'Создал чек', v: 'success' },
  update_receipt: { l: 'Обновил чек', v: 'success' },
  upsert_document: { l: 'Создал документ', v: 'info' },
  upsert_medical_card: { l: 'Обновил мед. карту', v: 'gold' },
  backup: { l: 'Резервное копирование', v: 'info' },
  upsert_promotion: { l: 'Изменил акцию', v: 'info' },
  upsert_booking: { l: 'Изменил бронирование', v: 'gold' },
  upsert_inventory: { l: 'Обновил склад', v: 'default' },
  upsert_user: { l: 'Изменил сотрудника', v: 'info' },
  'admin.platform_admin.created': { l: 'Создал Super Admin', v: 'success' },
  'admin.platform_admin.activated': { l: 'Включил Super Admin', v: 'info' },
  'admin.platform_admin.deactivated': { l: 'Отключил Super Admin', v: 'error' },
  'admin.platform_admin.password_reset': { l: 'Сбросил пароль Super Admin', v: 'warning' },
};

function getActionInfo(action: string): { l: string; v: string } {
  return ACTION_LABELS[action] || { l: action, v: 'default' };
}

export default function AuditLog() {
  const { activeClinic, clinic: authClinic, user } = useAuth();
  const clinic = activeClinic || authClinic;
  const isPlatformOwner = String(user?.platformRole || user?.role || '').toUpperCase() === 'PLATFORM_OWNER';
  const canLoadAudit = isPlatformOwner || Boolean(clinic?.id);

  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterAction, setFilterAction] = useState<string>('all');
  const [refreshKey, setRefreshKey] = useState(0);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [totalRecords, setTotalRecords] = useState(0);
  const pageSize = 100;

  useEffect(() => {
    if (!canLoadAudit) {
      setLogs([]);
      setPageCount(0);
      setTotalRecords(0);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    // The server derives scope from the authenticated identity. For a platform
    // owner this is strictly clinicId IS NULL; for a clinic user it is the
    // active clinic. A client-supplied clinic id is never an authorization input.
    api.getAuditLogPage(isPlatformOwner ? undefined : clinic?.id, pageSize, page)
      .then(result => {
        if (!active) return;
        setLogs(result.logs);
        setPageCount(result.pagination.pages);
        setTotalRecords(result.pagination.total);
      })
      .catch(() => { if (active) { setLogs([]); setPageCount(0); setTotalRecords(0); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [canLoadAudit, clinic?.id, isPlatformOwner, page, refreshKey]);

  useEffect(() => { setPage(1); }, [searchQuery, filterAction]);

  const hasNextPage = page < pageCount;

  const actionTypes = useMemo(() => {
    const types = new Set(logs.map(l => l.action).filter(Boolean));
    return ['all', ...Array.from(types).sort()] as string[];
  }, [logs]);

  const filteredLogs = useMemo(() => {
    let result = logs;
    if (filterAction !== 'all') result = result.filter(l => l.action === filterAction);
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter(l =>
        l.userName?.toLowerCase().includes(q) ||
        l.entityType?.toLowerCase().includes(q) ||
        l.action?.toLowerCase().includes(q) ||
        l.entityId?.toLowerCase().includes(q)
      );
    }
    return result;
  }, [logs, filterAction, searchQuery]);

  const exportLogs = () => {
    const csv = ['Дата,Пользователь,Действие,Тип сущности,ID сущности,Детали'].concat(
      filteredLogs.map(l => [
        l.createdAt, l.userName, l.action, l.entityType, l.entityId,
        l.details ? l.details.replace(/"/g, '""') : ''
      ].map(v => `"${v || ''}"`).join(','))
    ).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `audit_log_${isPlatformOwner ? 'platform' : clinic?.id || 'clinic'}_${new Date().toISOString().slice(0,10)}.csv`;
    link.click();
  };

  return (
    <div className="fade-in max-w-full overflow-x-hidden space-y-6">
      <PageHeader
        title={isPlatformOwner ? 'Аудит платформы' : 'Аудит-журнал'}
        subtitle={isPlatformOwner
          ? 'Только глобальные действия платформы и управление привилегированными доступами. Журналы клиник и медицинские данные не раскрываются.'
          : 'Кто что изменил и когда — аудит действий в активной организации'}
        icon={<Shield size={24} className="text-dv-gold" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button className="min-h-11" variant="secondary" icon={<RefreshCw size={14} />} onClick={() => setRefreshKey(k => k + 1)}>
              Обновить
            </Button>
            <Button className="min-h-11" variant="primary" icon={<Download size={14} />} onClick={exportLogs}>
              Экспорт страницы CSV
            </Button>
          </div>
        }
      />

      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-txt-muted" />
          <input placeholder="Поиск по пользователю, типу..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="pl-9 min-h-11" />
        </div>
        <select value={filterAction} onChange={e => setFilterAction(e.target.value)} className="dv-select w-full md:w-56 min-h-11">
          {actionTypes.map(a => (
            <option key={a} value={a}>{a === 'all' ? 'Все действия' : (getActionInfo(a).l || a)}</option>
          ))}
        </select>
      </div>

      <Card>
        {loading ? (
          <div className="p-3"><ListSkeleton count={6} /></div>
        ) : filteredLogs.length === 0 ? (
          <EmptyState
            icon={<Shield size={48} />}
            title="Журнал пуст"
            description={isPlatformOwner ? 'Платформенные действия будут записываться автоматически' : 'Действия будут записываться автоматически'}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-bdr-subtle">
                  <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-txt-muted whitespace-nowrap">Время</th>
                  <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-txt-muted whitespace-nowrap">Пользователь</th>
                  <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-txt-muted whitespace-nowrap">Действие</th>
                  <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-txt-muted whitespace-nowrap">Объект</th>
                  <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-txt-muted whitespace-nowrap">ID</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((log, _i) => {
                  const actionInfo = getActionInfo(log.action || '');
                  return (
                    <tr key={log.id} className="border-b border-white/[0.03] hover:bg-white/[0.02] transition-colors">
                      <td className="px-4 py-3 text-xs text-txt-secondary whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <Clock size={12} className="text-txt-ghost" />
                          {log.createdAt ? new Date(log.createdAt).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <UserIcon size={12} className="text-txt-ghost" />
                          <span className="text-xs text-txt-primary">{log.userName || '—'}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={actionInfo.v as any} size="xs">{actionInfo.l}</Badge>
                      </td>
                      <td className="px-4 py-3 text-xs text-txt-secondary">{log.entityType || '—'}</td>
                      <td className="px-4 py-3 text-xs text-txt-ghost font-mono truncate max-w-[120px]">{log.entityId || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {!canLoadAudit && <Card><p className="text-sm text-txt-muted">Выберите рабочую организацию, чтобы просмотреть её аудит.</p></Card>}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-center text-xs text-txt-ghost sm:text-left">
          Страница {page} из {Math.max(1, pageCount)} · {totalRecords} записей всего · {filteredLogs.length} на этой странице после фильтра
        </p>
        <div className="flex items-center justify-center gap-2">
          <Button variant="secondary" size="sm" className="min-h-11" disabled={page <= 1 || loading}
            onClick={() => setPage((value) => Math.max(1, value - 1))}>
            <ChevronLeft size={14} /> Назад
          </Button>
          <Button variant="secondary" size="sm" className="min-h-11" disabled={!hasNextPage || loading}
            onClick={() => setPage((value) => value + 1)}>
            Далее <ChevronRight size={14} />
          </Button>
        </div>
      </div>
    </div>
  );
}
