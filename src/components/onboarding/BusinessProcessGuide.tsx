import { useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { BookOpenCheck, Check, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, ExternalLink, Layers3, ShieldCheck, Target, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/ds/Button";
import { useModalFocusTrap } from "@/components/onboarding/useModalFocusTrap";
import type { RoleBusinessProcess } from "@/lib/roleBusinessProcesses";
import type { RoleOnboardingScenario, RoleOnboardingTask } from "@/lib/roleOnboarding";

interface BusinessProcessGuideProps {
  scenario: RoleOnboardingScenario;
  processes: readonly RoleBusinessProcess[];
  tasks: readonly RoleOnboardingTask[];
  completedProcessIds: readonly string[];
  onComplete: (processId: string) => void;
  onClose: () => void;
}

export function BusinessProcessGuide({
  scenario,
  processes,
  tasks,
  completedProcessIds,
  onComplete,
  onClose,
}: BusinessProcessGuideProps) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const [selectedId, setSelectedId] = useState(processes[0]?.id || "");
  const activeProcess = useMemo(
    () => processes.find((item) => item.id === selectedId) || processes[0],
    [processes, selectedId],
  );
  const completed = new Set(completedProcessIds);
  const completedCount = processes.filter((item) => completed.has(item.id)).length;
  const currentIndex = Math.max(0, processes.findIndex((item) => item.id === activeProcess?.id));
  const activeTaskById = useMemo(
    () => new Map(tasks.map((item) => [item.id, item])),
    [tasks],
  );
  const transition = reducedMotion ? { duration: 0 } : { duration: 0.22, ease: [0.16, 1, 0.3, 1] as const };
  const dialogRef = useModalFocusTrap<HTMLElement>(true, onClose);

  if (!activeProcess) {
    return (
      <div className="fixed inset-0 z-[95] flex items-center justify-center bg-surface-0/80 p-4 backdrop-blur-md">
        <section ref={dialogRef} className="w-full max-w-xl rounded-3xl border border-bdr bg-surface-1 p-6 text-txt-primary shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="dv-business-guide-title" tabIndex={-1}>
          <div className="flex items-center justify-between gap-3">
            <h2 id="dv-business-guide-title" className="text-lg font-semibold">{t("onboarding.guide.title", { defaultValue: "Бизнес-процессы" })}</h2>
            <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t("onboarding.guide.close", { defaultValue: "Закрыть" })}><X size={17} /></Button>
          </div>
          <p className="mt-3 text-sm leading-6 text-txt-secondary">{t("onboarding.guide.empty", { defaultValue: "Для этой роли пока нет отдельного бизнес-маршрута. Используйте доступные разделы и справку." })}</p>
          <Button className="mt-5" onClick={onClose}>{t("onboarding.guide.back", { defaultValue: "Вернуться в кабинет" })}</Button>
        </section>
      </div>
    );
  }

  const isComplete = completed.has(activeProcess.id);
  const goToProcess = (direction: -1 | 1) => {
    const next = Math.max(0, Math.min(processes.length - 1, currentIndex + direction));
    setSelectedId(processes[next]?.id || activeProcess.id);
  };
  const markLearned = () => {
    if (!isComplete) onComplete(activeProcess.id);
    if (currentIndex < processes.length - 1) setSelectedId(processes[currentIndex + 1].id);
  };

  return (
    <motion.div
      className="fixed inset-0 z-[95] flex items-stretch justify-center overflow-y-auto bg-surface-0/75 p-0 text-txt-primary backdrop-blur-lg sm:p-4 lg:p-6"
      initial={reducedMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={transition}
    >
      <motion.section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dv-business-guide-title"
        tabIndex={-1}
        className="flex min-h-[100dvh] w-full max-w-[1440px] flex-col overflow-hidden border border-bdr bg-surface-1 shadow-[0_32px_100px_rgba(2,6,23,0.34)] sm:min-h-0 sm:rounded-[28px]"
        initial={reducedMotion ? false : { y: 14, scale: 0.99 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8 }}
        transition={transition}
      >
        <header className="relative flex shrink-0 items-center justify-between gap-4 border-b border-bdr-subtle px-4 py-4 sm:px-6 lg:px-8">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-dv-gold to-transparent" />
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-dv-gold/25 bg-dv-gold/10 text-dv-gold"><BookOpenCheck size={20} /></span>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-dv-gold">{t("onboarding.guide.eyebrow", { defaultValue: "ОБУЧЕНИЕ ПО РОЛИ" })}</p>
              <h1 id="dv-business-guide-title" className="mt-0.5 truncate text-base font-semibold sm:text-lg">{t("onboarding.guide.title", { defaultValue: "Бизнес-процессы DentVision" })}</h1>
              <p className="mt-0.5 truncate text-xs text-txt-muted">{scenario.roleLabel}{scenario.key ? " · " + scenario.key : ""}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="hidden min-w-32 text-right sm:block">
              <p className="text-xs font-semibold tabular-nums">{completedCount} / {processes.length}</p>
              <p className="text-[10px] text-txt-muted">{t("onboarding.guide.learned", { defaultValue: "маршрутов изучено" })}</p>
            </div>
            <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t("onboarding.guide.close", { defaultValue: "Закрыть" })}><X size={18} /></Button>
          </div>
        </header>

        <div className="grid min-h-0 flex-1 lg:grid-cols-[300px_minmax(0,1fr)]">
          <aside className="border-b border-bdr-subtle bg-surface-2/45 p-3 sm:p-4 lg:overflow-y-auto lg:border-b-0 lg:border-r lg:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-txt-secondary">{t("onboarding.guide.routes", { defaultValue: "Рабочие сценарии" })}</p>
              <span className="rounded-full border border-bdr-subtle px-2 py-1 text-[10px] text-txt-muted">{processes.length}</span>
            </div>
            <nav aria-label={t("onboarding.guide.routes", { defaultValue: "Рабочие сценарии" })} className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
              {processes.map((item, index) => {
                const active = item.id === activeProcess.id;
                const done = completed.has(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? "step" : undefined}
                    onClick={() => setSelectedId(item.id)}
                    className={"flex min-w-[220px] items-center gap-3 rounded-2xl border p-3 text-left transition-colors lg:min-w-0 " + (active ? "border-dv-gold/40 bg-surface-1 shadow-sm" : "border-transparent hover:border-bdr-subtle hover:bg-surface-1/70")}
                  >
                    <span className={"flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-bold " + (done ? "bg-success/10 text-success" : active ? "bg-dv-gold/10 text-dv-gold" : "bg-surface-3 text-txt-muted")}>
                      {done ? <Check size={15} /> : String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={"block text-xs font-semibold leading-5 " + (active ? "text-txt-primary" : "text-txt-secondary")}>{item.title}</span>
                      <span className="mt-0.5 block text-[10px] text-txt-muted">{item.steps.length} {t("onboarding.guide.stages", { defaultValue: "этапов" })}</span>
                    </span>
                    {active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-dv-gold" />}
                  </button>
                );
              })}
            </nav>
            <div className="mt-4 hidden rounded-2xl border border-bdr-subtle bg-surface-1 p-3 lg:block">
              <div className="mb-2 flex items-center justify-between gap-2 text-[10px] font-semibold text-txt-muted">
                <span>{t("onboarding.guide.progress", { defaultValue: "Прогресс изучения" })}</span>
                <span className="tabular-nums">{Math.round(completedCount / processes.length * 100)}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                <motion.div className="h-full rounded-full bg-dv-gold" initial={false} animate={{ width: (completedCount / processes.length * 100) + "%" }} transition={transition} />
              </div>
            </div>
          </aside>

          <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeProcess.id}
                initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={transition}
                className="mx-auto max-w-4xl"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-dv-gold/25 bg-dv-gold/5 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-dv-gold">{t("onboarding.guide.process", { defaultValue: "БИЗНЕС-ПРОЦЕСС" })} {currentIndex + 1}</span>
                  {isComplete && <span className="inline-flex items-center gap-1 rounded-full border border-success/20 bg-success/5 px-3 py-1 text-[10px] font-semibold text-success"><CheckCircle2 size={12} /> {t("onboarding.guide.markedLearned", { defaultValue: "Изучено" })}</span>}
                </div>
                <h2 className="mt-4 text-2xl font-semibold tracking-tight sm:text-3xl">{activeProcess.title}</h2>
                <p className="mt-3 max-w-3xl text-sm leading-7 text-txt-secondary">{activeProcess.purpose}</p>

                <div className="mt-6 rounded-2xl border border-bdr-subtle bg-surface-2/55 p-4 sm:p-5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-txt-primary"><Target size={15} className="text-dv-gold" /> {t("onboarding.guide.result", { defaultValue: "Как выглядит правильный результат" })}</div>
                  <p className="mt-2 text-sm leading-6 text-txt-secondary">{activeProcess.outcome}</p>
                </div>

                <div className="mt-7">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">{t("onboarding.guide.sequence", { defaultValue: "Последовательность работы" })}</h3>
                    <span className="inline-flex items-center gap-1 text-[10px] text-txt-muted"><Layers3 size={12} /> {activeProcess.steps.length} {t("onboarding.guide.stages", { defaultValue: "этапов" })}</span>
                  </div>
                  <div className="space-y-3">
                    {activeProcess.steps.map((item, index) => {
                      const task = item.taskId
                        ? activeTaskById.get(item.taskId) || (scenario.roleKey === "verified" ? activeTaskById.get(item.taskId.replace("personal.user.", "personal.verified.")) : undefined)
                        : undefined;
                      return (
                        <motion.article
                          key={item.title}
                          initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ ...transition, delay: reducedMotion ? 0 : index * 0.035 }}
                          className="relative overflow-hidden rounded-2xl border border-bdr-subtle bg-surface-1 p-4 sm:p-5"
                        >
                          <div className="flex gap-3 sm:gap-4">
                            <div className="relative flex shrink-0 flex-col items-center">
                              <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-dv-gold/25 bg-dv-gold/8 text-xs font-bold text-dv-gold">{String(index + 1).padStart(2, "0")}</span>
                              {index < activeProcess.steps.length - 1 && <span aria-hidden="true" className="mt-2 h-full min-h-8 w-px bg-bdr-strong" />}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h4 className="text-sm font-semibold text-txt-primary">{item.title}</h4>
                                <span className="rounded-full bg-surface-2 px-2 py-1 text-[10px] font-medium text-txt-muted">{item.owner}</span>
                              </div>
                              <p className="mt-2 text-xs leading-6 text-txt-secondary sm:text-sm">{item.instruction}</p>
                              <div className="mt-3 rounded-xl border border-bdr-subtle bg-surface-2/55 p-3">
                                <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.1em] text-txt-muted"><ShieldCheck size={12} /> {t("onboarding.guide.checkpoint", { defaultValue: "Контрольная точка" })}</p>
                                <p className="mt-1 text-xs leading-5 text-txt-secondary">{item.checkpoint}</p>
                              </div>
                              {task && (
                                <Link to={task.href} onClick={onClose} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-dv-gold/25 bg-dv-gold/5 px-3 py-2 text-xs font-semibold text-dv-gold transition-colors hover:bg-dv-gold/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dv-gold">
                                  {task.title}
                                  <ExternalLink size={13} />
                                </Link>
                              )}
                            </div>
                          </div>
                        </motion.article>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-7 rounded-2xl border border-amber-500/25 bg-amber-500/[0.045] p-4 sm:p-5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-txt-primary"><CircleAlert size={15} className="text-amber-500" /> {t("onboarding.guide.pitfalls", { defaultValue: "Где чаще всего ошибаются" })}</div>
                  <ul className="mt-3 space-y-2">
                    {activeProcess.pitfalls.map((item) => <li key={item} className="flex gap-2 text-xs leading-5 text-txt-secondary"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />{item}</li>)}
                  </ul>
                </div>

                <div className="sticky bottom-0 mt-7 flex flex-col-reverse gap-2 border-t border-bdr-subtle bg-surface-1/95 py-4 backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2">
                    <Button variant="ghost" className="min-h-11" onClick={onClose}>{t("onboarding.guide.back", { defaultValue: "Вернуться в кабинет" })}</Button>
                    <Button variant="secondary" className="min-h-11" disabled={currentIndex === 0} onClick={() => goToProcess(-1)}><ChevronLeft size={15} /> {t("onboarding.back", { defaultValue: "Назад" })}</Button>
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <Button variant="secondary" className="min-h-11" onClick={markLearned} disabled={isComplete && currentIndex === processes.length - 1}>
                      {isComplete ? t("onboarding.guide.learnedButton", { defaultValue: "Изучено" }) : t("onboarding.guide.markLearned", { defaultValue: "Отметить как изученное" })}
                      <Check size={15} />
                    </Button>
                    <Button className="min-h-11" onClick={() => goToProcess(1)} disabled={currentIndex === processes.length - 1}>
                      {t("onboarding.guide.nextProcess", { defaultValue: "Следующий процесс" })} <ChevronRight size={15} />
                    </Button>
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      </motion.section>
    </motion.div>
  );
}

export default BusinessProcessGuide;
