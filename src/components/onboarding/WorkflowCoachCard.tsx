import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { BookOpenText, ChevronDown, CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

type CoachStep = { title: string; detail: string };

interface WorkflowCoachCardProps {
  topic: string;
  title: string;
  summary: string;
  steps: readonly CoachStep[];
  warning: string;
  className?: string;
}

/**
 * A small, dismissible-in-place learning card for a live workspace.
 * It explains the next business transition without taking over the screen
 * or suggesting that reading the guidance performs the underlying operation.
 */
export function WorkflowCoachCard({
  topic,
  title,
  summary,
  steps,
  warning,
  className = "",
}: WorkflowCoachCardProps) {
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const [expanded, setExpanded] = useState(false);
  const key = (part: string) => `onboarding.coach.${topic}.${part}`;
  const motionDuration = reduceMotion ? 0 : 0.18;

  return (
    <section
      aria-labelledby={`workflow-coach-${topic}-title`}
      className={`rounded-2xl border border-dv-gold/20 bg-gradient-to-br from-dv-gold/[0.055] via-surface-1 to-surface-1 p-3.5 shadow-sm sm:p-4 ${className}`}
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-dv-gold/20 bg-dv-gold/10 text-dv-gold">
          <BookOpenText size={17} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-dv-gold">
            {t("onboarding.coach.eyebrow", { defaultValue: "ПОДСКАЗКА ПО ПРОЦЕССУ" })}
          </p>
          <h3 id={`workflow-coach-${topic}-title`} className="mt-1 text-sm font-semibold leading-5 text-txt-primary">
            {t(key("title"), { defaultValue: title })}
          </h3>
          <p className="mt-1.5 text-xs leading-5 text-txt-secondary">
            {t(key("summary"), { defaultValue: summary })}
          </p>
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={`workflow-coach-${topic}-details`}
          onClick={() => setExpanded((value) => !value)}
          className="flex min-h-10 shrink-0 items-center gap-1 rounded-xl px-2 text-xs font-semibold text-txt-secondary transition-colors hover:bg-surface-2 hover:text-txt-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dv-gold"
        >
          <span>{expanded
            ? t("onboarding.coach.collapse", { defaultValue: "Свернуть" })
            : t("onboarding.coach.expand", { defaultValue: "Разобрать" })}</span>
          <ChevronDown size={14} className={`transition-transform duration-200 ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            id={`workflow-coach-${topic}-details`}
            initial={reduceMotion ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ duration: motionDuration, ease: "easeOut" }}
            className="overflow-hidden"
          >
            <ol className="ml-1 mt-4 space-y-3 border-l border-dv-gold/25 pl-4">
              {steps.map((step, index) => (
                <li key={step.title} className="relative">
                  <span className="absolute -left-[21px] top-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-dv-gold/35 bg-surface-1 text-[9px] font-bold text-dv-gold">
                    {index + 1}
                  </span>
                  <h4 className="text-xs font-semibold text-txt-primary">
                    {t(key(`step${index + 1}Title`), { defaultValue: step.title })}
                  </h4>
                  <p className="mt-1 text-xs leading-5 text-txt-secondary">
                    {t(key(`step${index + 1}Detail`), { defaultValue: step.detail })}
                  </p>
                </li>
              ))}
            </ol>
            <div className="mt-4 flex gap-2 rounded-xl border border-amber-500/20 bg-amber-500/[0.045] p-3">
              <CircleAlert size={15} className="mt-0.5 shrink-0 text-amber-500" aria-hidden="true" />
              <p className="text-xs leading-5 text-txt-secondary">
                <strong className="font-semibold text-txt-primary">{t("onboarding.coach.important", { defaultValue: "Важно:" })}</strong>{" "}
                {t(key("warning"), { defaultValue: warning })}
              </p>
            </div>
            <p className="mt-2 text-[10px] leading-4 text-txt-muted">
              {t("onboarding.coach.disclaimer", { defaultValue: "Подсказка объясняет порядок работы, но не выполняет операцию и не меняет её статус." })}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

export default WorkflowCoachCard;
