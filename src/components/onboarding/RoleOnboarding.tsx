import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRight, BookOpenCheck, Building2, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Compass, ShieldCheck, Sparkles, X } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/ds/Button";
import BusinessProcessGuide from "@/components/onboarding/BusinessProcessGuide";
import { resolveRoleBusinessProcesses } from "@/lib/roleBusinessProcesses";
import { useAuth } from "@/store/auth.store";
import { useIam } from "@/iam";
import { localizeRoleOnboardingScenario } from "@/lib/roleOnboardingLocalization";
import {
  resolveRoleOnboardingScenario,
  resolveTourSteps,
  type RoleOnboardingTask,
} from "@/lib/roleOnboarding";
import type { RoleOnboardingTourStep } from "@/lib/roleOnboardingTours";
import * as api from "@/utils/api";

type PanelMode = "closed" | "welcome" | "setup" | "tour" | "guide";
const DEFAULT_PROGRESS: api.RoleOnboardingProgress = {
  id: null,
  contextKey: "",
  roleKey: "",
  currentStep: "welcome",
  wizardStep: 0,
  tourStep: 0,
  completedSteps: [],
  welcomeDismissed: false,
  tourCompleted: false,
  updatedAt: null,
};
function taskAt(tasks: readonly RoleOnboardingTask[], index: number): RoleOnboardingTask | null {
  if (!tasks.length) return null;
  if (index === 0) return tasks[0];
  if (index === 1) return tasks[1] || tasks[0];
  return tasks[tasks.length - 1];
}

function findVisibleTourTarget(selector: string): HTMLElement | null {
  if (typeof document === "undefined" || typeof window === "undefined") return null;
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  if (rect.right <= 0 || rect.left >= window.innerWidth || rect.bottom <= 0 || rect.top >= window.innerHeight) return null;
  return element;
}

export function RoleOnboarding() {
  const {
    user,
    isAuthenticated,
    activeWorkspace,
    effectiveRole,
    role,
    roleInfo,
    permissions,
  } = useAuth();
  const iam = useIam();
  const prefersReducedMotion = useReducedMotion();
  const location = useLocation();
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const contextIdentity = [
    user?.id || "anonymous",
    activeWorkspace?.scopeType || "PERSONAL",
    activeWorkspace?.organizationId || activeWorkspace?.scopeId || "PERSONAL",
    activeWorkspace?.branchId || "NO_BRANCH",
    activeWorkspace?.roleKey || effectiveRole || role || "UNKNOWN",
  ].join(":");
  const queryKey = useMemo(() => ["role-onboarding-progress", contextIdentity], [contextIdentity]);
  const { data, isFetched } = useQuery({
    queryKey,
    queryFn: () => api.getRoleOnboardingProgress(),
    enabled: Boolean(isAuthenticated && user?.id),
    staleTime: 30_000,
    retry: 2,
  });
  const progress = data || DEFAULT_PROGRESS;
  const scenario = useMemo(() => resolveRoleOnboardingScenario({
    workspace: activeWorkspace,
    effectiveRole,
    role: String(role || ""),
    roleLabel: roleInfo?.label,
    permissions: Array.isArray(permissions) ? permissions : [],
    pages: iam.pages,
  }), [activeWorkspace, effectiveRole, role, roleInfo?.label, permissions, iam.pages]);
  const localizedScenario = useMemo(
    () => localizeRoleOnboardingScenario(scenario, t as unknown as Parameters<typeof localizeRoleOnboardingScenario>[1]),
    [scenario, t],
  );

  const [mode, setMode] = useState<PanelMode>("closed");
  const [expanded, setExpanded] = useState(true);
  const [tourSteps, setTourSteps] = useState<RoleOnboardingTourStep[]>([]);
  const businessProcesses = useMemo(() => resolveRoleBusinessProcesses(scenario), [scenario]);
  const [tourIndex, setTourIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<DOMRect | null>(null);
  const [saveError, setSaveError] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const pendingPatchRef = useRef<api.RoleOnboardingProgressPatch | null>(null);
  const savingRef = useRef(false);
  const initializedContext = useRef<string | null>(null);
  const lastContextIdentity = useRef(contextIdentity);
  const panelOriginPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (lastContextIdentity.current === contextIdentity) return;
    lastContextIdentity.current = contextIdentity;
    pendingPatchRef.current = null;
    setSaveError(false);
    setRetrying(false);
  }, [contextIdentity]);

  useEffect(() => {
    if (!isFetched || !isAuthenticated || initializedContext.current === contextIdentity) return;
    initializedContext.current = contextIdentity;
    panelOriginPathRef.current = location.pathname === "/" ? "/ai" : location.pathname;
    if (progress.currentStep === "setup") {
      setMode("setup");
    } else if (progress.currentStep === "tour") {
      const available = resolveTourSteps(localizedScenario, (selector) => Boolean(findVisibleTourTarget(selector)));
      if (available.length) {
        setTourSteps(available);
        setTourIndex(Math.min(progress.tourStep || 0, available.length - 1));
        setMode("tour");
      } else {
        setMode("closed");
      }
    } else if (!progress.welcomeDismissed && progress.currentStep === "welcome") {
      setMode("welcome");
    } else {
      setMode("closed");
    }
  }, [contextIdentity, isFetched, isAuthenticated, location.pathname, progress.currentStep, progress.welcomeDismissed, progress.tourStep, localizedScenario]);

  const flushPending = useCallback(async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    let hadFailure = false;
    try {
      while (pendingPatchRef.current) {
        const patchToSave = pendingPatchRef.current;
        pendingPatchRef.current = null;
        try {
          await api.updateRoleOnboardingProgress(patchToSave);
        } catch {
          const newer: api.RoleOnboardingProgressPatch = pendingPatchRef.current || {};
          const completedSteps = Array.from(new Set([
            ...(patchToSave.completedSteps || []),
            ...(newer.completedSteps || []),
          ]));
          pendingPatchRef.current = {
            ...patchToSave,
            ...newer,
            ...(completedSteps.length ? { completedSteps } : {}),
          };
          hadFailure = true;
          break;
        }
      }
      setSaveError(hadFailure);
      if (!hadFailure) void queryClient.invalidateQueries({ queryKey });
    } finally {
      savingRef.current = false;
    }
  }, [queryClient, queryKey]);

  const persist = useCallback((patch: api.RoleOnboardingProgressPatch) => {
    queryClient.setQueryData<api.RoleOnboardingProgress>(queryKey, (current) => {
      const previous = current || DEFAULT_PROGRESS;
      const completedSteps = Array.from(new Set([
        ...(previous.completedSteps || []),
        ...(patch.completedSteps || []),
        ...(patch.completedStep ? [patch.completedStep] : []),
      ]));
      return {
        ...previous,
        ...patch,
        completedSteps,
        welcomeDismissed: previous.welcomeDismissed || patch.welcomeDismissed === true,
        updatedAt: new Date().toISOString(),
      };
    });

    const pending = pendingPatchRef.current || {};
    const completedSteps = Array.from(new Set([
      ...(pending.completedSteps || []),
      ...(pending.completedStep ? [pending.completedStep] : []),
      ...(patch.completedSteps || []),
      ...(patch.completedStep ? [patch.completedStep] : []),
    ]));
    const nextPatch: api.RoleOnboardingProgressPatch = {
      ...pending,
      ...patch,
      ...(completedSteps.length ? { completedSteps } : {}),
    };
    delete nextPatch.completedStep;
    pendingPatchRef.current = nextPatch;
    void flushPending();
  }, [flushPending, queryClient, queryKey]);

  const retrySave = useCallback(() => {
    if (!pendingPatchRef.current || retrying) return;
    setRetrying(true);
    void flushPending().finally(() => setRetrying(false));
  }, [flushPending, retrying]);

  useEffect(() => {
    // A direct deep link is an intentional request to work. Do not keep an
    // introduction overlay over a destination the user navigated to.
    if (mode === "welcome" && panelOriginPathRef.current && location.pathname !== panelOriginPathRef.current) {
      persist({ welcomeDismissed: true, currentStep: "checklist" });
      setMode("closed");
    } else if (mode === "setup" && panelOriginPathRef.current && location.pathname !== panelOriginPathRef.current) {
      persist({ currentStep: "setup" });
      setMode("closed");
    }
  }, [location.pathname, mode, persist]);

  useEffect(() => {
    if (mode !== "welcome" && mode !== "setup") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (mode === "welcome") {
        persist({ welcomeDismissed: true, currentStep: "checklist" });
      } else {
        persist({ currentStep: "setup" });
      }
      setMode("closed");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mode, persist]);

  const startSetup = () => {
    persist({ welcomeDismissed: true, currentStep: "setup", wizardStep: 0 });
    setMode("setup");
  };

  const skipWelcome = () => {
    persist({ welcomeDismissed: true, currentStep: "checklist", wizardStep: 0 });
    setMode("closed");
  };

  const closeForLater = () => {
    if (mode === "setup") persist({ currentStep: "setup", wizardStep: currentWizardStep });
    else if (mode === "welcome") persist({ currentStep: "welcome" });
    setMode("closed");
  };

  const currentWizardStep = Math.max(0, Math.min(2, progress.wizardStep || 0));
  const wizardTask = taskAt(localizedScenario.tasks, currentWizardStep);
  const wizardTitle = [
    t("onboarding.setup.steps.workspace"),
    t("onboarding.setup.steps.cabinet"),
    t("onboarding.setup.steps.firstAction"),
  ][currentWizardStep];
  const wizardDescription = currentWizardStep === 0
    ? localizedScenario.setupIntro
    : currentWizardStep === 1
      ? t("onboarding.setup.descriptions.cabinet")
      : t("onboarding.setup.descriptions.firstAction");

  const startTour = useCallback(() => {
    const available = resolveTourSteps(localizedScenario, (selector) => Boolean(findVisibleTourTarget(selector)));
    if (!available.length) {
      persist({ currentStep: "checklist" });
      setMode("closed");
      return;
    }
    const nextIndex = Math.min(progress.tourStep || 0, available.length - 1);
    setTourSteps(available);
    setTourIndex(nextIndex);
    persist({ currentStep: "tour", tourStep: nextIndex });
    setMode("tour");
  }, [localizedScenario, progress.tourStep, persist]);

  const finishTour = useCallback(() => {
    persist({ currentStep: "checklist", tourCompleted: true, tourStep: 0 });
    setMode("closed");
    setTargetRect(null);
  }, [persist]);

  useEffect(() => {
    const replayTour = () => startTour();
    window.addEventListener("dentvision:onboarding:replay", replayTour);
    return () => window.removeEventListener("dentvision:onboarding:replay", replayTour);
  }, [startTour]);

  useEffect(() => {
    if (mode !== "tour") {
      setTargetRect(null);
      return;
    }
    const update = () => {
      const step = tourSteps[tourIndex];
      const element = step ? findVisibleTourTarget(step.target) : null;
      setTargetRect(element ? element.getBoundingClientRect() : null);
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [mode, tourSteps, tourIndex]);

  useEffect(() => {
    if (mode !== "tour") return;
    const currentTarget = tourSteps[tourIndex]?.target;
    const available = resolveTourSteps(localizedScenario, (selector) => Boolean(findVisibleTourTarget(selector)));
    if (!available.length) {
      finishTour();
      return;
    }
    const matchedIndex = available.findIndex((step) => step.target === currentTarget);
    const nextIndex = matchedIndex >= 0 ? matchedIndex : Math.min(tourIndex, available.length - 1);
    const unchanged = available.length === tourSteps.length
      && available.every((step, index) => step.target === tourSteps[index]?.target
        && step.title === tourSteps[index]?.title
        && step.description === tourSteps[index]?.description);
    if (!unchanged) setTourSteps(available);
    if (nextIndex !== tourIndex) setTourIndex(nextIndex);
  }, [localizedScenario, mode, tourSteps, tourIndex, finishTour]);

  const advanceTour = () => {
    const next = tourIndex + 1;
    if (next >= tourSteps.length) {
      finishTour();
      return;
    }
    setTourIndex(next);
    persist({ currentStep: "tour", tourStep: next });
  };

  const completed = progress.completedSteps || [];
  const completedBusinessProcessIds = completed.filter((id) => id.startsWith("guide.")).map((id) => id.slice("guide.".length));
  const isTaskVerified = (taskId: string) => completed.includes("verified." + taskId);
  const isTaskConfirmed = (taskId: string) => completed.includes(taskId);
  const isTaskDone = (taskId: string) => isTaskVerified(taskId) || isTaskConfirmed(taskId);
  const completedCount = localizedScenario.tasks.filter((item) => isTaskDone(item.id)).length;
  const taskCount = localizedScenario.tasks.length;
  const percentage = taskCount ? Math.round((completedCount / taskCount) * 100) : 100;
  const nextTask = localizedScenario.tasks.find((item) => !isTaskDone(item.id));

  useEffect(() => {
    const handleTaskVerified = (event: Event) => {
      const taskId = (event as CustomEvent<{ taskId?: unknown }>).detail?.taskId;
      if (typeof taskId !== "string" || !localizedScenario.tasks.some((item) => item.id === taskId)) return;
      const verifiedId = "verified." + taskId;
      if (!completed.includes(verifiedId)) persist({ completedStep: verifiedId, currentStep: "checklist" });
    };
    window.addEventListener("dentvision:onboarding:task-verified", handleTaskVerified);
    return () => window.removeEventListener("dentvision:onboarding:task-verified", handleTaskVerified);
  }, [localizedScenario.tasks, completed, persist]);

  const markTaskComplete = (item: RoleOnboardingTask) => {
    if (!isTaskDone(item.id)) persist({ completedStep: item.id, currentStep: "checklist" });
  };

  const openBusinessGuide = () => {
    const nextStep = mode === "welcome" || progress.currentStep === "setup" ? "setup" : "checklist";
    persist({ welcomeDismissed: true, currentStep: nextStep, wizardStep: progress.wizardStep || 0 });
    setMode("guide");
  };

  const markBusinessProcessLearned = (processId: string) => {
    const progressId = "guide." + processId;
    const currentStep = progress.currentStep === "setup" ? "setup" : "checklist";
    if (!completed.includes(progressId)) persist({ completedStep: progressId, currentStep });
  };

  const isAuthEntryRoute = /^\/(?:login|register|forgot-password|reset-password|onboarding)(?:\/|$)/i.test(location.pathname);
  const isPublicDiscoveryRoute = ["/book/discover", "/diagnostics/discover", "/medical-labs/discover", "/dental-labs/discover"].includes(location.pathname);
  if (!isAuthenticated || !user?.id || !isFetched || isAuthEntryRoute || isPublicDiscoveryRoute) return null;

  const enterLink = (item: RoleOnboardingTask) => (
    <Link
      to={item.href}
      onClick={() => setMode("closed")}
      className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-dv-gold transition-colors hover:bg-dv-gold/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dv-gold"
    >
      {t("onboarding.openSection")}
      <ArrowRight size={13} aria-hidden="true" />
    </Link>
  );

  const motionTransition = prefersReducedMotion ? { duration: 0 } : { duration: 0.2, ease: [0.16, 1, 0.3, 1] as const };

  return (
    <>
      <AnimatePresence>
        {mode === "welcome" && (
          <motion.div
            key="role-onboarding-welcome"
            className="pointer-events-none fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-surface-2/70 p-3 backdrop-blur-[2px] sm:p-6"
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={motionTransition}
          >
            <motion.section
              role="dialog"
              aria-modal="false"
              aria-labelledby="dv-onboarding-welcome-title"
              className="pointer-events-auto my-auto max-h-[min(92dvh,860px)] w-full max-w-5xl overflow-y-auto rounded-[30px] border border-bdr bg-surface-1 text-txt-primary shadow-[0_32px_100px_rgba(2,6,23,0.32)]"
              initial={prefersReducedMotion ? false : { y: 22, opacity: 0, scale: 0.985 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { y: 12, opacity: 0, scale: 0.99 }}
              transition={{ ...motionTransition, duration: prefersReducedMotion ? 0 : 0.34 }}
            >
              <div className="grid lg:grid-cols-[1.08fr_0.92fr]">
                <div className="flex min-w-0 flex-col p-5 sm:p-8 lg:p-10">
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2 rounded-full border border-dv-gold/20 bg-dv-gold/5 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-dv-gold">
                      <Sparkles size={14} aria-hidden="true" />
                      {t("onboarding.brand")}
                    </span>
                    <button
                      type="button"
                      onClick={skipWelcome}
                      className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-txt-muted transition-colors hover:bg-surface-2 hover:text-txt-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dv-gold"
                      aria-label={t("onboarding.welcome.close")}
                    >
                      <X size={18} />
                    </button>
                  </div>

                  <div className="mt-8 inline-flex w-fit max-w-full items-center gap-2 rounded-full border border-bdr-subtle bg-surface-2/70 px-3 py-2 text-xs">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500 shadow-[0_0_0_4px_rgba(16,185,129,0.12)]" />
                    <span className="truncate font-semibold text-txt-primary">{localizedScenario.roleLabel}</span>
                    {activeWorkspace?.name && (
                      <>
                        <span className="text-txt-muted">/</span>
                        <span className="truncate text-txt-muted">{activeWorkspace.name}</span>
                      </>
                    )}
                  </div>

                  <h1 id="dv-onboarding-welcome-title" className="mt-5 max-w-2xl text-[clamp(1.8rem,4vw,2.7rem)] font-semibold leading-[1.08] tracking-[-0.045em] text-txt-primary">
                    {localizedScenario.title}
                  </h1>
                  <p className="mt-4 max-w-2xl text-sm leading-7 text-txt-secondary sm:text-base sm:leading-7">
                    {localizedScenario.description}
                  </p>

                  <div className="mt-7 grid gap-2.5 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
                    {localizedScenario.benefits.map((benefit, index) => (
                      <motion.div
                        key={benefit}
                        initial={prefersReducedMotion ? false : { y: 10, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        transition={{ ...motionTransition, delay: prefersReducedMotion ? 0 : 0.08 + index * 0.07 }}
                        className="flex min-w-0 items-start gap-2.5 rounded-2xl border border-bdr-subtle bg-surface-2/55 p-3.5 transition-colors hover:border-dv-gold/30 hover:bg-surface-2"
                      >
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-dv-gold/10 text-dv-gold">
                          <Check size={13} strokeWidth={2.6} aria-hidden="true" />
                        </span>
                        <p className="text-xs leading-5 text-txt-secondary">{benefit}</p>
                      </motion.div>
                    ))}
                  </div>

                  <div className="sticky bottom-0 z-20 -mx-5 -mb-5 mt-6 flex flex-col-reverse gap-2.5 border-t border-bdr-subtle bg-surface-1/95 px-5 py-4 shadow-[0_-8px_26px_rgba(2,6,23,0.12)] backdrop-blur-xl sm:-mx-8 sm:-mb-8 sm:flex-row sm:items-center sm:justify-between sm:px-8 lg:static lg:mx-0 lg:mb-0 lg:border-0 lg:bg-transparent lg:px-0 lg:py-0 lg:pt-8 lg:shadow-none lg:backdrop-blur-none">
                    <Button type="button" variant="ghost" size="lg" className="min-h-12" onClick={openBusinessGuide}>
                      <BookOpenCheck size={16} /> {t("onboarding.guide.open", { defaultValue: "Изучить бизнес-процессы" })}
                    </Button>
                    <Button type="button" size="lg" className="min-h-12 shadow-[0_10px_26px_rgba(190,145,55,0.18)]" onClick={startSetup}>
                      {t("onboarding.welcome.start")}
                      <ArrowRight size={16} />
                    </Button>
                  </div>
                </div>

                <motion.div
                  data-testid="onboarding-welcome-preview" className="relative isolate hidden min-h-[360px] items-center justify-center overflow-hidden bg-surface-0 px-5 py-8 text-txt-primary sm:min-h-[430px] sm:px-8 lg:flex lg:min-h-full"
                  initial={prefersReducedMotion ? false : { opacity: 0.7 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.55 }}
                >
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_18%_16%,color-mix(in_srgb,var(--dv-gold)_27%,transparent),transparent_35%),radial-gradient(circle_at_84%_78%,color-mix(in_srgb,var(--dv-info)_17%,transparent),transparent_38%),linear-gradient(145deg,var(--dv-surface-0),var(--dv-surface-1)_52%,var(--dv-surface-2))]" />
                  <div className="absolute inset-0 opacity-[0.12] [background-image:linear-gradient(var(--dv-border-subtle)_1px,transparent_1px),linear-gradient(90deg,var(--dv-border-subtle)_1px,transparent_1px)] [background-size:34px_34px] [mask-image:linear-gradient(to_bottom,black,transparent_88%)]" />
                  <motion.div
                    aria-hidden="true"
                    className="absolute -left-16 -top-16 h-64 w-64 rounded-full border border-dv-gold/20"
                    animate={prefersReducedMotion ? undefined : { rotate: 360, scale: [1, 1.045, 1] }}
                    transition={{ rotate: { duration: 34, repeat: Infinity, ease: "linear" }, scale: { duration: 7, repeat: Infinity, ease: "easeInOut" } }}
                  />
                  <motion.div
                    aria-hidden="true"
                    className="absolute -bottom-24 -right-16 h-72 w-72 rounded-full border border-info/20"
                    animate={prefersReducedMotion ? undefined : { rotate: -360, scale: [1, 1.06, 1] }}
                    transition={{ rotate: { duration: 42, repeat: Infinity, ease: "linear" }, scale: { duration: 8, repeat: Infinity, ease: "easeInOut" } }}
                  />

                  <div className="relative z-10 w-full max-w-md">
                    <div className="mb-4 flex items-center justify-between gap-3">
                      <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-dv-gold-light">DENTVISION / WORKSPACE</span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-success/25 bg-success/10 px-2.5 py-1 text-[10px] font-semibold text-success">
                        <span className="h-1.5 w-1.5 rounded-full bg-success" />
                        {t("onboarding.welcome.ready")}
                      </span>
                    </div>

                    <motion.div
                      className="rounded-[26px] border border-bdr-subtle bg-glass-strong p-4 shadow-[0_28px_80px_rgba(0,0,0,0.32)] backdrop-blur-2xl sm:p-5"
                      initial={prefersReducedMotion ? false : { y: 18, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      transition={{ ...motionTransition, duration: prefersReducedMotion ? 0 : 0.48, delay: prefersReducedMotion ? 0 : 0.12 }}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-dv-gold/25 bg-dv-gold/10 text-dv-gold-light">
                            <Building2 size={20} aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-txt-secondary">{t("onboarding.welcome.workspaceLabel")}</p>
                            <p className="mt-1 truncate text-sm font-semibold text-txt-primary">{activeWorkspace?.name || localizedScenario.roleLabel}</p>
                            <p className="mt-0.5 truncate text-xs text-txt-secondary">{localizedScenario.roleLabel}</p>
                          </div>
                        </div>
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-success/10 text-success">
                          <CheckCircle2 size={17} />
                        </span>
                      </div>

                      <div className="mt-5 flex items-center gap-3 rounded-2xl border border-bdr-subtle bg-surface-2/70 px-3.5 py-3">
                        <ShieldCheck size={17} className="shrink-0 text-info" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-txt-primary">{t("onboarding.welcome.accessTitle")}</p>
                          <p className="mt-0.5 text-[11px] leading-4 text-txt-secondary">{t("onboarding.welcome.accessDescription")}</p>
                        </div>
                      </div>

                      <div className="mt-5">
                        <div className="mb-3 flex items-center justify-between gap-3">
                          <p className="text-[10px] font-bold uppercase tracking-[0.17em] text-txt-secondary">{t("onboarding.welcome.firstSteps")}</p>
                          <span className="text-[10px] font-medium text-txt-muted">{localizedScenario.tasks.length} · {t("onboarding.checklist.title")}</span>
                        </div>
                        <div className="space-y-2">
                          {localizedScenario.tasks.slice(0, 3).map((item, index) => (
                            <motion.div
                              key={item.id}
                              initial={prefersReducedMotion ? false : { x: 12, opacity: 0 }}
                              animate={{ x: 0, opacity: 1 }}
                              transition={{ ...motionTransition, delay: prefersReducedMotion ? 0 : 0.2 + index * 0.08 }}
                              className="flex items-center gap-3 rounded-xl border border-bdr-subtle bg-glass px-3 py-2.5"
                            >
                              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-[11px] font-semibold text-dv-gold-light">{index + 1}</span>
                              <span className="min-w-0 flex-1 truncate text-xs font-medium text-txt-secondary">{item.title}</span>
                              <ChevronRight size={15} className="shrink-0 text-txt-muted" aria-hidden="true" />
                            </motion.div>
                          ))}
                          {localizedScenario.tasks.length === 0 && (
                            <p className="rounded-xl border border-bdr-subtle bg-surface-2/70 px-3 py-3 text-xs text-txt-secondary">{t("onboarding.welcome.roleSectionsFallback")}</p>
                          )}
                        </div>
                      </div>

                      <div className="mt-5 flex items-center justify-between border-t border-bdr-subtle pt-4 text-[10px] text-txt-muted">
                        <span className="inline-flex items-center gap-1.5"><ShieldCheck size={12} /> {t("onboarding.welcome.noPermissionsChanged")}</span>
                        <span>{t("onboarding.welcome.personalRoute")}</span>
                      </div>
                    </motion.div>

                    <motion.div
                      className="mx-auto mt-4 flex w-fit items-center gap-2 rounded-full border border-bdr-subtle bg-surface-1/90 px-3 py-2 text-[11px] text-txt-secondary shadow-xl backdrop-blur-xl"
                      initial={prefersReducedMotion ? false : { y: 8, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      transition={{ ...motionTransition, delay: prefersReducedMotion ? 0 : 0.28 }}
                    >
                      <Sparkles size={13} className="text-amber-200" />
                      {t("onboarding.welcome.routePrepared")}
                    </motion.div>
                  </div>
                </motion.div>
              </div>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {mode === "setup" && (
          <motion.div
            key="role-onboarding-setup"
            className="pointer-events-none fixed inset-0 z-[90] flex items-center justify-center overflow-y-auto bg-surface-0/30 p-3 backdrop-blur-[2px] sm:p-6"
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={motionTransition}
          >
            <motion.section
              role="dialog"
              aria-modal="false"
              aria-labelledby="dv-onboarding-setup-title"
              className="pointer-events-auto my-auto max-h-[min(90dvh,760px)] w-full max-w-2xl overflow-y-auto rounded-[28px] border border-bdr bg-surface-1 text-txt-primary shadow-[0_28px_90px_rgba(2,6,23,0.3)]"
              initial={prefersReducedMotion ? false : { y: 14, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={motionTransition}
            >
              <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={currentWizardStep}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 9 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
                transition={motionTransition}
              >
                <div className="px-5 pt-5 sm:px-7 sm:pt-7">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-dv-gold">{t("onboarding.setup.label")}</p>
                  <button type="button" onClick={closeForLater} className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-txt-muted hover:bg-surface-2" aria-label={t("onboarding.setup.later")}><X size={18} /></button>
                </div>
                <div className="mt-5 flex items-center gap-2" role="group" aria-label={t("onboarding.setup.step", { current: currentWizardStep + 1, total: 3 })}>
                  {[0, 1, 2].map((stepIndex) => (
                    <span key={stepIndex} className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3"><motion.span className="absolute inset-y-0 left-0 rounded-full bg-dv-gold" initial={false} animate={{ width: stepIndex <= currentWizardStep ? "100%" : "0%" }} transition={motionTransition} /></span>
                  ))}
                </div>
                <p className="mt-4 text-xs text-txt-muted">{t("onboarding.setup.step", { current: currentWizardStep + 1, total: 3 })}</p>
                <h2 id="dv-onboarding-setup-title" className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">{wizardTitle}</h2>
                <p className="mt-2 text-sm leading-6 text-txt-secondary">{wizardDescription}</p>
              </div>
              {wizardTask && (
                <div className="mx-5 mt-5 flex items-center justify-between gap-3 rounded-2xl border border-bdr-subtle bg-surface-2/70 p-4 sm:mx-7">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-txt-primary">{wizardTask.title}</p>
                    <p className="mt-1 text-xs leading-5 text-txt-secondary">{wizardTask.description}</p>
                  </div>
                  {enterLink(wizardTask)}
                </div>
              )}
              </motion.div>
            </AnimatePresence>
              {saveError && (
                <div role="status" className="mx-5 mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-red-500/20 bg-red-500/5 px-3 py-2 text-xs text-red-600 sm:mx-7">
                  <span>{t("onboarding.saveError")}</span>
                  <Button type="button" size="sm" variant="secondary" loading={retrying} onClick={retrySave}>{t("onboarding.retrySave")}</Button>
                </div>
              )}
              <div className="sticky bottom-0 z-20 mt-6 flex flex-col-reverse gap-2 border-t border-bdr-subtle bg-surface-1/95 px-5 py-4 shadow-[0_-8px_24px_rgba(2,6,23,0.10)] backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between sm:px-7">
                <div className="flex items-center gap-2">
                  <Button type="button" variant="ghost" className="min-h-11" onClick={closeForLater}>{t("onboarding.setup.later")}</Button>
                  {currentWizardStep > 0 && <Button type="button" variant="secondary" className="min-h-11" onClick={() => persist({ currentStep: "setup", wizardStep: currentWizardStep - 1 })}><ChevronLeft size={15} /> {t("onboarding.back")}</Button>}
                </div>
                <Button
                  type="button"
                  className="min-h-11"
                  onClick={() => {
                    if (currentWizardStep >= 2) {
                      persist({ currentStep: "checklist", wizardStep: 0 });
                      setMode("closed");
                    } else {
                      persist({ currentStep: "setup", wizardStep: currentWizardStep + 1 });
                    }
                  }}
                >
                  {currentWizardStep >= 2 ? t("onboarding.setup.finish") : t("onboarding.next")}
                  <ChevronRight size={15} />
                </Button>
              </div>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {mode === "guide" && (
          <BusinessProcessGuide
            scenario={localizedScenario}
            processes={businessProcesses}
            tasks={localizedScenario.tasks}
            completedProcessIds={completedBusinessProcessIds}
            onComplete={markBusinessProcessLearned}
            onClose={() => setMode("closed")}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {mode === "tour" && (
          <motion.div
            key="role-onboarding-tour"
            className="pointer-events-none fixed inset-0 z-[85]"
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={motionTransition}
          >
            {targetRect && (
              <motion.div
                aria-hidden="true"
                className="fixed rounded-xl border-2 border-dv-gold shadow-[0_0_0_9999px_rgba(2,6,23,0.48)]"
                animate={prefersReducedMotion ? undefined : { boxShadow: ["0 0 0 9999px rgba(2,6,23,0.48), 0 0 0 0 rgba(197,157,79,0.32)", "0 0 0 9999px rgba(2,6,23,0.48), 0 0 0 8px rgba(197,157,79,0.04)"] }}
                transition={{ duration: 1.8, repeat: prefersReducedMotion ? 0 : Infinity, ease: "easeInOut" }}
                style={{
                  left: Math.max(3, targetRect.left - 4),
                  top: Math.max(3, targetRect.top - 4),
                  width: Math.min(window.innerWidth - 6, targetRect.width + 8),
                  height: Math.min(window.innerHeight - 6, targetRect.height + 8),
                }}
              />
            )}
            <motion.section
              role="dialog"
              aria-modal="false"
              aria-labelledby="dv-onboarding-tour-title"
              className="pointer-events-auto fixed bottom-[calc(var(--dv-bottomnav-height,3.5rem)+var(--dv-safe-bottom)+12px)] left-3 right-3 w-auto rounded-2xl border border-bdr bg-surface-1 p-4 text-txt-primary shadow-2xl sm:bottom-auto sm:left-auto sm:right-5 sm:top-24 sm:w-[min(360px,calc(100vw-2rem))]"
              initial={prefersReducedMotion ? false : { y: 8, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={motionTransition}
            >
              <div className="flex items-center justify-between gap-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-dv-gold">{t("onboarding.tour.counter", { current: tourIndex + 1, total: tourSteps.length })}</p>
                <button type="button" className="flex min-h-9 min-w-9 items-center justify-center rounded-lg text-txt-muted hover:bg-surface-2" onClick={finishTour} aria-label={t("onboarding.tour.skip")}><X size={16} /></button>
              </div>
              <h2 id="dv-onboarding-tour-title" className="mt-2 text-base font-semibold">{tourSteps[tourIndex]?.title}</h2>
              <p className="mt-1 text-sm leading-6 text-txt-secondary">{tourSteps[tourIndex]?.description}</p>
              <div className="mt-4 flex items-center justify-between gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={finishTour}>{t("onboarding.tour.skip")}</Button>
                <div className="flex items-center gap-2">
                  {tourIndex > 0 && <Button type="button" size="sm" variant="secondary" onClick={() => {
                    const next = tourIndex - 1;
                    setTourIndex(next);
                    persist({ currentStep: "tour", tourStep: next });
                  }}><ChevronLeft size={14} /> {t("onboarding.back")}</Button>}
                  <Button type="button" size="sm" onClick={advanceTour}>{tourIndex === tourSteps.length - 1 ? t("onboarding.tour.finish") : t("onboarding.next")} <ChevronRight size={14} /></Button>
                </div>
              </div>
              {!targetRect && <p className="mt-2 text-[11px] text-txt-muted">{t("onboarding.tour.targetOffscreen")}</p>}
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>

      {mode === "closed" && taskCount > 0 && (
        <motion.aside
          aria-label={t("onboarding.checklist.ariaLabel")}
          className="fixed bottom-[calc(var(--dv-bottomnav-height,3.5rem)+var(--dv-safe-bottom)+12px)] right-3 z-[70] w-[min(360px,calc(100vw-1.5rem))] sm:bottom-5 sm:right-5"
          initial={prefersReducedMotion ? false : { y: 10, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={motionTransition}
        >
          <div className="overflow-hidden rounded-2xl border border-bdr bg-surface-1 text-txt-primary shadow-xl">
            <div className="flex items-center gap-3 px-3.5 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-dv-gold/10 text-dv-gold"><CircleHelp size={17} /></span>
              <button type="button" className="min-w-0 flex-1 text-left" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
                <span className="block text-sm font-semibold">{t("onboarding.checklist.title")}</span>
                <span className="mt-0.5 block text-xs text-txt-muted">{t("onboarding.checklist.progress", { completed: completedCount, total: taskCount, percent: percentage })}</span>
              </button>
              <button type="button" onClick={openBusinessGuide} className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-txt-muted transition-colors hover:bg-surface-2 hover:text-txt-primary" aria-label={t("onboarding.guide.open", { defaultValue: "Бизнес-процессы" })}><BookOpenCheck size={16} /></button>
              <button type="button" onClick={() => setExpanded((value) => !value)} className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-txt-muted transition-colors hover:bg-surface-2 hover:text-txt-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dv-gold" aria-label={expanded ? t("onboarding.checklist.collapse") : t("onboarding.checklist.expand")}>
                <motion.span animate={{ rotate: expanded ? 180 : 0 }} transition={motionTransition}><ChevronDown size={17} /></motion.span>
              </button>
            </div>
            <div role="progressbar" aria-label={t("onboarding.checklist.progress", { completed: completedCount, total: taskCount, percent: percentage })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentage} className="h-1 bg-surface-3"><motion.div className="h-full bg-dv-gold" initial={false} animate={{ width: percentage + "%" }} transition={motionTransition} /></div>
            {expanded && (
              <div className="max-h-[min(52vh,430px)] overflow-y-auto overscroll-contain p-3.5">
                <p className="mb-3 text-xs leading-5 text-txt-secondary">{localizedScenario.setupIntro}</p>
                <p className="mb-3 rounded-xl border border-bdr-subtle bg-surface-2/60 px-3 py-2 text-[11px] leading-5 text-txt-muted">{t("onboarding.checklist.disclaimer")}</p>
                {localizedScenario.tasks.map((item) => {
                  const verified = isTaskVerified(item.id);
                  const done = isTaskDone(item.id);
                  return (
                    <div key={item.id} className="flex items-start gap-2.5 border-t border-bdr-subtle py-3 first:border-t-0 first:pt-0">
                      <button
                        type="button"
                        onClick={() => markTaskComplete(item)}
                        aria-label={verified ? t("onboarding.checklist.verifiedLabel", { task: item.title }) : done ? t("onboarding.checklist.completedLabel", { task: item.title }) : t("onboarding.checklist.markCompleteLabel", { task: item.title })}
                        aria-pressed={done}
                        disabled={verified}
                        className={"mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors " + (done ? "border-dv-gold bg-dv-gold text-dv-gold-on" : "border-bdr-strong text-transparent hover:border-dv-gold")}
                      >
                        <Check size={12} />
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className={"text-xs font-semibold leading-5 " + (verified ? "text-success" : done ? "text-txt-muted line-through" : "text-txt-primary")}>{item.title}</p>
                        {verified && <p className="mt-0.5 text-[10px] font-semibold text-success">{t("onboarding.checklist.verifiedBySystem")}</p>}
                        {done && !verified && <p className="mt-0.5 text-[10px] font-medium text-txt-muted">{t("onboarding.checklist.confirmedByYou")}</p>}
                        <p className="mt-0.5 text-[11px] leading-4 text-txt-muted">{item.description}</p>
                        <div className="mt-1.5">{enterLink(item)}</div>
                      </div>
                    </div>
                  );
                })}
                {saveError && <div role="status" className="mt-2 flex flex-wrap items-center gap-2 text-xs text-red-500"><span>{t("onboarding.saveError")}</span><Button type="button" size="sm" variant="secondary" loading={retrying} onClick={retrySave}>{t("onboarding.retrySave")}</Button></div>}
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-bdr-subtle pt-3">
                  {progress.currentStep === "setup" && (
                    <Button type="button" size="sm" variant="secondary" onClick={() => setMode("setup")}>{t("onboarding.checklist.resume")}</Button>
                  )}
                  <Button type="button" size="sm" variant="secondary" onClick={openBusinessGuide}><BookOpenCheck size={14} /> {t("onboarding.guide.open", { defaultValue: "Бизнес-процессы" })}</Button>
                  <Button type="button" size="sm" variant="secondary" onClick={startTour}><Compass size={14} /> {progress.tourCompleted ? t("onboarding.checklist.repeatTour") : t("onboarding.checklist.showTour")}</Button>
                  {nextTask && <Link to={nextTask.href} onClick={() => setMode("closed")} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-dv-gold hover:bg-dv-gold/10">{t("onboarding.checklist.nextStep")} <ArrowRight size={13} /></Link>}
                  {!nextTask && <p className="text-xs font-semibold text-dv-gold">{t("onboarding.checklist.finished")}</p>}
                </div>
              </div>
            )}
          </div>
        </motion.aside>
      )}

      {mode === "closed" && taskCount === 0 && (businessProcesses.length > 0 || saveError) && (
        <div className="fixed bottom-5 right-5 z-[70] flex items-center gap-2 rounded-2xl border border-bdr bg-surface-1 p-2 shadow-lg">
          {businessProcesses.length > 0 && <Button type="button" size="sm" variant="secondary" onClick={openBusinessGuide}><BookOpenCheck size={14} /> {t("onboarding.guide.open", { defaultValue: "Бизнес-процессы" })}</Button>}
          {saveError && <span role="status" className="px-2 text-xs text-txt-secondary">{t("onboarding.saveError")}</span>}
        </div>
      )}
    </>
  );
}
export default RoleOnboarding;