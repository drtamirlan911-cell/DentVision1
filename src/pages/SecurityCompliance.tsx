import React, { useState, useEffect } from 'react';
import { ListSkeleton } from '@/components/ui/ds';
import { Shield, Smartphone, Monitor, Globe, Clock, CheckCircle2, Brain } from 'lucide-react';
import * as api from '../utils/api';
import { useAuthStore } from '../store/auth.store';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/ds/Card';
import { Button } from '../components/ui/ds/Button';
import { Badge } from '../components/ui/ds/Badge';
import { PageHeader } from '../components/ui/ds/StatCard';
import { Switch } from '@/components/ui/ds/Misc';
import { useToast } from '@/components/ui/ds/Toast';



export default function SecurityCompliance() {
  const toast = useToast();
  const user = useAuthStore((s) => s.user);
  const isPlatformOwner = String((user as any)?.platformRole || user?.role || '').toUpperCase() === 'PLATFORM_OWNER';
  const [dashboard, setDashboard] = useState<any>(null);
  const [sessions, setSessions] = useState<any[]>([]);
  const [consents, setConsents] = useState<any[]>([]);
  const [requiredConsentItems, setRequiredConsentItems] = useState<Awaited<ReturnType<typeof api.getRequiredConsents>>['items']>([]);
  const [aiActions, setAiActions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [dash, sess, cons, ai, required] = await Promise.all([
        api.getComplianceDashboard().catch(() => null),
        api.getSessions().catch(() => []),
        api.getConsents().catch(() => []),
        api.getAIActions().catch(() => []),
        api.getRequiredConsents().catch(() => null),
      ]);
      setDashboard(dash);
      setSessions(Array.isArray(sess) ? sess : []);
      setConsents(Array.isArray(cons) ? cons : []);
      setAiActions(Array.isArray(ai) ? ai : []);
      setRequiredConsentItems(Array.isArray(required?.items) ? required.items : []);
    } catch { /* ignore */ }
    setLoading(false);
  };

  useEffect(() => {
    if (!user) { setLoading(false); return; }
    load();
  }, [user]);

  const handleConsent = async (type: string, accepted: boolean, version?: string) => {
    setBusy(`consent-${type}`);
    try {
      if (accepted) {
        if (!version) throw new Error('Откройте опубликованную редакцию документа перед подтверждением');
        await api.updateConsent(type, true, version);
      } else {
        await api.updateConsent(type, false);
      }
      toast.success(accepted ? 'Согласие сохранено' : 'Согласие отозвано');
      await load();
    } catch (error) {
      toast.error((error as Error)?.message || 'Ошибка сохранения согласия');
    } finally {
      setBusy(null);
    }
  };

  const handleExpireSession = async (id: string) => {
    setBusy(`session-${id}`);
    try {
      await api.expireSession(id);
      toast.success('Сессия завершена');
      await load();
    } catch { toast.error('Ошибка'); }
    setBusy(null);
  };

  const handleExpireAll = async () => {
    setBusy('expire-all');
    try {
      await api.expireAllSessions();
      toast.success('Все сессии завершены');
      await load();
    } catch { toast.error('Ошибка'); }
    setBusy(null);
  };

  const handleConfirmAI = async (id: string) => {
    setBusy(`ai-${id}`);
    try {
      await api.confirmAIAction(id);
      toast.success('AI действие подтверждено');
      await load();
    } catch { toast.error('Ошибка'); }
    setBusy(null);
  };

  const consentMap = new Map(consents.map((consent) => [consent.type, consent.accepted]));

  return (
    <div className="max-w-full md:max-w-4xl mx-auto p-4 md:p-6 space-y-6 overflow-x-hidden">
      <PageHeader
        title="Security & Compliance"
        subtitle="Безопасность, согласия, аудит AI и управление сессиями"
        icon={<Shield size={20} />}
        actions={
          <Button size="sm" variant="secondary" onClick={load} disabled={loading}>
            Обновить
          </Button>
        }
      />

      {!user ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Shield size={40} className="text-txt-muted mb-4" />
          <p className="text-txt-muted text-sm">Войдите в аккаунт для доступа к безопасности и согласиям</p>
        </div>
      ) : loading ? (
        <ListSkeleton count={5} />
      ) : (
        <>
          {/* Active Sessions */}
          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                <Monitor size={16} className="text-dv-gold" />
                Активные сессии ({sessions.length})
                <Button size="sm" variant="danger" className="ml-auto min-h-11" onClick={handleExpireAll} disabled={busy === 'expire-all'}>
                  Завершить все
                </Button>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {sessions.length === 0 ? (
                <p className="text-sm text-txt-muted py-4 text-center">Нет активных сессий</p>
              ) : (
                <div className="space-y-2">
                  {sessions.map((s) => (
                    <div key={s.id} className="flex items-center justify-between p-3 rounded-lg border border-white/[0.05]">
                      <div className="flex items-center gap-3 min-w-0">
                        {s.device === 'Mobile' ? <Smartphone size={16} className="text-txt-muted shrink-0" /> : <Monitor size={16} className="text-txt-muted shrink-0" />}
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-txt-primary truncate">{s.browser || 'Unknown'} · {s.device || 'Unknown'}</p>
                          <p className="text-xs text-txt-muted">
                            <Globe size={10} className="inline mr-1" />{s.ipAddress || '—'} · <Clock size={10} className="inline mr-1" />{s.lastActivity ? new Date(s.lastActivity).toLocaleString('ru-RU') : '—'}
                          </p>
                        </div>
                      </div>
                      <Button size="sm" variant="ghost" className="text-error shrink-0 min-h-11" onClick={() => handleExpireSession(s.id)} disabled={busy === `session-${s.id}`}>
                        Завершить
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Security Stats */}
          {dashboard && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Card>
                <CardContent className="p-3 text-center">
                  <p className="text-xl font-bold text-txt-primary">{sessions.length}</p>
                  <p className="text-[10px] text-txt-muted">Активных сессий</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3 text-center">
                  <p className="text-xl font-bold text-txt-primary">{consents.filter((c) => c.accepted).length}/{consents.length}</p>
                  <p className="text-[10px] text-txt-muted">Согласий активно</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3 text-center">
                  <p className="text-xl font-bold text-txt-primary">{dashboard.failedLogins24h || 0}</p>
                  <p className="text-[10px] text-txt-muted">Неудачных входов (24ч)</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-3 text-center">
                  <p className="text-xl font-bold text-txt-primary">{aiActions.filter((a) => a.doctorConfirmed).length}/{aiActions.length}</p>
                  <p className="text-[10px] text-txt-muted">AI действий подтверждено</p>
                </CardContent>
              </Card>
            </div>
          )}

          {/* Consent Management */}
          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                <CheckCircle2 size={16} className="text-dv-gold" />
                Согласия на обработку данных
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {requiredConsentItems.length === 0 ? (
                <p className="py-4 text-center text-sm text-txt-muted">Для этой роли нет доступных согласий в опубликованном каталоге.</p>
              ) : requiredConsentItems.map((item) => {
                const storedAccepted = consentMap.get(item.type) === true;
                const currentAccepted = item.status === 'accepted';
                const separateFlow = ['platform_offer', 'ai_assistant', 'ai_image_analysis'].includes(item.type);
                const canAccept = !separateFlow
                  && item.documentStatus === 'PUBLISHED'
                  && Boolean(item.requiredVersion)
                  && item.status !== 'accepted';
                const canWithdraw = !separateFlow && storedAccepted;
                return (
                  <div key={item.type} className="flex flex-col gap-3 rounded-xl border border-bdr-subtle p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-txt-primary">{item.title}</p>
                      <p className="mt-1 text-xs text-txt-muted">
                        {item.status === 'accepted'
                          ? `Принята актуальная редакция ${item.requiredVersion}`
                          : item.status === 'stale'
                            ? `Прежняя редакция ${item.acceptedVersion || 'неизвестна'} устарела; требуется новое подтверждение`
                            : item.status === 'unpublished'
                              ? 'Нет утверждённой и опубликованной редакции. Принятие заблокировано.'
                              : `Требуется ознакомление с редакцией ${item.requiredVersion}`}
                      </p>
                      {item.documentStatus === 'PUBLISHED' && item.link && (
                        <a href={item.link} target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-11 items-center text-xs font-medium text-dv-gold underline underline-offset-2">
                          Открыть редакцию {item.requiredVersion}
                        </a>
                      )}
                      {separateFlow && (
                        <p className="mt-1 text-xs text-txt-muted">
                          {item.type === 'platform_offer'
                            ? 'Подписание оферты выполняется уполномоченным представителем организации через юридический кабинет и ЭЦП.'
                            : 'Отдельное согласие управляется в личном кабинете пациента; общий переключатель не используется.'}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {!separateFlow && (
                        <Switch
                          checked={currentAccepted}
                          disabled={busy === `consent-${item.type}` || (!currentAccepted && !canAccept)}
                          onCheckedChange={(next) => void handleConsent(item.type, next, item.requiredVersion)}
                          ariaLabel={item.title}
                        />
                      )}
                      {canWithdraw && item.status !== 'accepted' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          className="min-h-11"
                          disabled={busy === `consent-${item.type}`}
                          onClick={() => void handleConsent(item.type, false)}
                        >
                          Отозвать прежнее согласие
                        </Button>
                      )}
                      {separateFlow && item.type !== 'platform_offer' && (
                        <Button size="sm" variant="secondary" className="min-h-11" onClick={() => window.location.assign('/patient-portal/assistant')}>
                          Открыть
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          {/* AI Action Log */}
          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                <Brain size={16} className="text-dv-gold" />
                AI Governance — история действий
              </CardTitle>
            </CardHeader>
            <CardContent>
              {aiActions.length === 0 ? (
                <p className="text-sm text-txt-muted py-4 text-center">Нет записей AI</p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-auto">
                  {aiActions.map((a) => (
                    <div key={a.id} className="flex items-center justify-between p-3 rounded-lg border border-white/[0.05]">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-medium text-txt-primary">{a.agent}</p>
                          {a.doctorConfirmed ? (
                            <Badge variant="success" size="xs">Подтверждено</Badge>
                          ) : (
                            <Badge variant="gold" size="xs">Ожидает</Badge>
                          )}
                        </div>
                        <p className="text-xs text-txt-muted mt-0.5">{a.model || '—'} · {a.createdAt ? new Date(a.createdAt).toLocaleString('ru-RU') : '—'}</p>
                      </div>
                      {!a.doctorConfirmed && !isPlatformOwner && (
                        <Button size="sm" variant="primary" className="min-h-11" onClick={() => handleConfirmAI(a.id)} disabled={busy === `ai-${a.id}`}>
                          Подтвердить
                        </Button>
                      )}
                      {!a.doctorConfirmed && isPlatformOwner && (
                        <span className="text-xs text-txt-muted">Требуется клиническое право подтверждения</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
