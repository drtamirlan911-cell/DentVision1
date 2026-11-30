import React, { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Database, Download, CheckCircle, HardDrive, AlertTriangle, Shield } from 'lucide-react';
import * as api from '../utils/api';
import { encryptBackupPayload } from '../lib/backupEncryption';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/ds/Card';
import { Button } from '../components/ui/ds/Button';
import { PageHeader } from '../components/ui/ds/StatCard';
import type { Clinic, User, RoleInfo } from '../types';

export default function Backup() {
  const { clinic } = useOutletContext<{ clinic: Clinic; user: User; roleInfo: RoleInfo }>();
  const [backupData, setBackupData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [encrypting, setEncrypting] = useState(false);
  const [exportConfirmed, setExportConfirmed] = useState(false);
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [confirmBackupPassphrase, setConfirmBackupPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);

  const createBackup = async () => {
    if (!exportConfirmed) {
      setError('Подтвердите право на экспорт медицинских и персональных данных клиники.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await api.createBackup(clinic.id);
      setBackupData(data);
      setBackupPassphrase('');
      setConfirmBackupPassphrase('');
    } catch (err: any) {
      setError(err.message || 'Ошибка создания бэкапа');
    } finally {
      setLoading(false);
    }
  };

  const downloadBackup = async () => {
    if (!backupData || encrypting) return;
    if (!exportConfirmed) {
      setError('Подтвердите, что резервная копия содержит персональные и медицинские данные.');
      return;
    }
    if (backupPassphrase.trim().length < 16) {
      setError('Пароль резервной копии должен содержать не менее 16 символов.');
      return;
    }
    if (backupPassphrase !== confirmBackupPassphrase) {
      setError('Пароли не совпадают.');
      return;
    }

    setEncrypting(true);
    setError(null);
    try {
      const envelope = await encryptBackupPayload(backupData, backupPassphrase);
      const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = `dentvision_backup_${clinic.id}_${new Date().toISOString().slice(0,10)}.dvbackup.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      setBackupPassphrase('');
      setConfirmBackupPassphrase('');
      setBackupData(null);
      setExportConfirmed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось зашифровать резервную копию');
    } finally {
      setEncrypting(false);
    }
  };

  const tableEntries = backupData ? Object.entries(backupData).filter(([key, value]) => key !== 'metadata' && key !== 'warnings' && key !== 'clinicId' && (Array.isArray(value) || (value !== null && typeof value === 'object'))) : [];
  const metadata = backupData?.metadata || (backupData ? {
    tables: tableEntries.length,
    records: tableEntries.reduce((total, [, rows]) => total + (Array.isArray(rows) ? rows.length : rows ? 1 : 0), 0),
    clinic_id: backupData.clinicId || clinic.id,
  } : null);
  const excludedRecords = (backupData?.metadata?.excludedRecords || {}) as Record<string, number>;
  const excludedRecordCount = Object.values(excludedRecords).reduce((total, count) => total + Number(count || 0), 0);

  return (
    <div className="fade-in max-w-full overflow-x-hidden space-y-6">
      <PageHeader
        title="Резервное копирование"
        subtitle="Создание и загрузка резервных копий данных клиники"
        icon={<Database size={24} className="text-dv-gold" />}
      />

      {/* Backup Controls */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-dv-gold/10">
              <HardDrive size={18} className="text-dv-gold" />
            </div>
            <div>
              <p className="text-sm font-bold text-txt-primary">Создать бэкап</p>
              <p className="text-xs text-txt-muted">Данные разрешённых активных филиалов</p>
            </div>
          </div>
          <label className="mb-3 flex min-h-9 cursor-pointer items-center gap-2 py-1 text-xs leading-4 text-txt-secondary">
            <input
              type="checkbox"
              checked={exportConfirmed}
              onChange={(event) => setExportConfirmed(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-dv-gold"
            />
            Я подтверждаю право на экспорт данных этой клиники и безопасное хранение файла.
          </label>
          <Button
            variant="primary"
            className="w-full min-h-11"
            disabled={!exportConfirmed}
            loading={loading}
            icon={!loading ? <Database size={14} /> : undefined}
            onClick={createBackup}
          >
            Создать резервную копию
          </Button>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/10">
              <Download size={18} className="text-emerald-400" />
            </div>
            <div>
              <p className="text-sm font-bold text-txt-primary">Скачать бэкап</p>
              <p className="text-xs text-txt-muted">JSON-файл на компьютер</p>
            </div>
          </div>
          <Button
            variant="secondary"
            className="w-full min-h-11"
            disabled={!backupData || encrypting || !exportConfirmed || backupPassphrase.trim().length < 16 || backupPassphrase !== confirmBackupPassphrase}
            loading={encrypting}
            icon={!encrypting ? <Download size={14} /> : undefined}
            onClick={downloadBackup}
          >
            Скачать зашифрованный файл
          </Button>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-3 mb-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-500/10">
              <Shield size={18} className="text-sky-400" />
            </div>
            <div>
              <p className="text-sm font-bold text-txt-primary">Статус шифрования</p>
              <p className="text-xs text-txt-muted">Защита данных пациентов</p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-lg bg-sky-500/8 border border-sky-500/15 p-3">
            <Shield size={14} className="text-sky-400" />
            <span className="text-xs text-sky-400 font-semibold">Файл шифруется перед скачиванием</span>
          </div>
          <p className="mt-2 text-[10px] leading-4 text-txt-ghost">
            AES-256-GCM + PBKDF2-SHA-256. Пароль обрабатывается только в браузере и не отправляется серверу. Это не означает, что все персональные поля уже зашифрованы в базе.
          </p>
        </Card>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-error/20 bg-error/8 p-3">
          <AlertTriangle size={14} className="text-error" />
          <span className="text-sm text-error">{error}</span>
        </div>
      )}

      {backupData && (
        <Card className="space-y-4 p-5">
          <div>
            <h3 className="text-sm font-bold text-txt-primary">Защита выгрузки</h3>
            <p className="mt-1 text-xs leading-5 text-txt-muted">
              Экспорт уже подтверждён перед запросом данных. Перед сохранением файл шифруется локально в браузере. Используйте длинную уникальную парольную фразу и храните её отдельно от файла.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-txt-secondary">
              Пароль резервной копии
              <input
                type="password"
                autoComplete="new-password"
                value={backupPassphrase}
                onChange={(event) => setBackupPassphrase(event.target.value)}
                minLength={16}
                className="mt-1.5 min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary"
                placeholder="Не менее 16 символов"
              />
            </label>
            <label className="block text-xs font-medium text-txt-secondary">
              Повторите пароль
              <input
                type="password"
                autoComplete="new-password"
                value={confirmBackupPassphrase}
                onChange={(event) => setConfirmBackupPassphrase(event.target.value)}
                minLength={16}
                className="mt-1.5 min-h-11 w-full rounded-xl border border-bdr-subtle bg-surface-1 px-3 text-sm text-txt-primary"
                placeholder="Повторите пароль"
              />
            </label>
          </div>
          <p className="text-[11px] leading-4 text-txt-ghost">
            Восстановление из зашифрованного файла требует отдельной проверенной процедуры; этот экран пока выполняет экспорт, а не восстановление.
          </p>
        </Card>
      )}

      {backupData && Array.isArray(backupData.warnings) && backupData.warnings.length > 0 && (
        <div role="alert" className="space-y-1 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 text-xs text-amber-700 dark:text-amber-300">
          <p className="font-semibold">Выгрузка может быть неполной</p>
          {backupData.warnings.map((warning: string, index: number) => <p key={index}>{warning}</p>)}
        </div>
      )}

      {excludedRecordCount > 0 && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 text-xs text-txt-secondary">
          <p className="font-semibold">Исключено записей из-за ограничения филиального доступа: {excludedRecordCount}</p>
          <p className="mt-1">
            {Object.entries(excludedRecords).filter(([, count]) => Number(count) > 0).map(([kind, count]) => `${kind}: ${count}`).join(' · ')}
          </p>
          <p className="mt-1">Не используйте эту выгрузку как полный архив до сверки исключённых записей.</p>
        </div>
      )}

      {Array.isArray(backupData?.metadata?.omittedConfiguration) && backupData.metadata.omittedConfiguration.length > 0 && (
        <div className="rounded-xl border border-bdr-subtle bg-surface-1 p-3 text-xs text-txt-secondary">
          <p className="font-semibold">Настройки, не включённые в экспорт</p>
          <p className="mt-1">{backupData.metadata.omittedConfiguration.join(' · ')}</p>
          <p className="mt-1">Секреты интеграций и филиальные параметры экспортируются через отдельный защищённый процесс управления секретами.</p>
        </div>
      )}

      {/* Backup Results */}
      {backupData && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <CheckCircle size={16} className="text-emerald-400" />
                  Бэкап создан успешно
                </span>
                <span className="text-xs text-txt-muted">
                  {new Date().toLocaleString('ru-RU')}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {metadata && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-lg bg-white/5 p-3 text-center">
                      <p className="text-2xl font-bold text-txt-primary">{metadata.tables}</p>
                      <p className="text-[10px] uppercase text-txt-muted">Таблиц</p>
                    </div>
                    <div className="rounded-lg bg-white/5 p-3 text-center">
                      <p className="text-2xl font-bold text-dv-gold">{metadata.records}</p>
                      <p className="text-[10px] uppercase text-txt-muted">Записей</p>
                    </div>
                    <div className="rounded-lg bg-white/5 p-3 text-center">
                      <p className="text-sm font-bold text-txt-primary">{metadata.clinic_id}</p>
                      <p className="text-[10px] uppercase text-txt-muted">Клиника</p>
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-bdr-subtle">
                        <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-txt-muted whitespace-nowrap">Таблица</th>
                        <th className="px-4 py-3 text-right text-xs font-bold uppercase tracking-wider text-txt-muted whitespace-nowrap">Записей</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tableEntries.map(([table, rows]) => (
                        <tr key={table} className="border-b border-white/[0.03]">
                          <td className="px-3 py-2 text-xs text-txt-primary font-semibold">{table}</td>
                          <td className="px-3 py-2 text-right text-xs text-txt-secondary">
                            {Array.isArray(rows) ? rows.length : rows ? 1 : 0}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      )}

      {/* Info */}
      <Card className="border-sky-500/15 bg-sky-500/5">
        <CardContent className="p-4">
          <h4 className="text-xs font-bold text-sky-400 mb-2">О резервном копировании</h4>
          <ul className="space-y-1 text-xs text-txt-secondary">
            <li>• Выгрузка ограничена активными филиалами, которые разрешены вашей организационной роли</li>
            <li>• Перед скачиванием файл шифруется в браузере алгоритмом AES-256-GCM; пароль не передаётся серверу</li>
            <li>• Записи без подтверждённого активного филиала исключаются и показываются отдельным предупреждением</li>
            <li>• Потерянный пароль восстановить нельзя — храните его отдельно от файла</li>
            <li>• Проверенный процесс восстановления из файла ещё не реализован</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
