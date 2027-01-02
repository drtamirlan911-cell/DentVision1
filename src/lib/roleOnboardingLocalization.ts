import type { RoleOnboardingScenario } from "./roleOnboarding";

export type OnboardingTranslate = (
  key: string,
  options?: { defaultValue?: string; [key: string]: unknown },
) => string;

function targetKey(target: string): string | null {
  return target.match(/data-onboarding=['"]([^'"]+)['"]/)?.[1] || null;
}

/**
 * Resolve role, task and tour copy from the active locale while retaining the
 * scenario resolver's Russian source copy as a safe fallback.
 */
export function localizeRoleOnboardingScenario(
  scenario: RoleOnboardingScenario,
  translate: OnboardingTranslate,
): RoleOnboardingScenario {
  const scenarioPath = scenario.key.replace(/:/g, ".");
  const family = scenario.key.split(":", 1)[0];
  const roleLabel = translate(`onboarding.roles.${scenario.roleKey}`, {
    defaultValue: scenario.roleLabel,
  });
  const resolveCopy = (field: string, fallback: string): string => {
    const familyFallback = translate(`onboarding.scenarioDefaults.${family}.${field}`, {
      defaultValue: fallback,
      role: roleLabel,
    });
    return translate(`onboarding.scenarios.${scenarioPath}.${field}`, {
      defaultValue: familyFallback,
      role: roleLabel,
    });
  };

  return {
    ...scenario,
    roleLabel,
    title: resolveCopy("title", scenario.title),
    description: resolveCopy("description", scenario.description),
    benefits: scenario.benefits.map((benefit, index) => resolveCopy(`benefits.${index}`, benefit)),
    setupIntro: resolveCopy("setup", scenario.setupIntro),
    tasks: scenario.tasks.map((item) => ({
      ...item,
      title: translate(`onboarding.tasks.${item.id}.title`, { defaultValue: item.title }),
      description: translate(`onboarding.tasks.${item.id}.description`, { defaultValue: item.description }),
      actionLabel: translate("onboarding.openSection", { defaultValue: item.actionLabel }),
    })),
    tour: scenario.tour.map((step) => {
      const key = targetKey(step.target);
      if (!key) return step;
      return {
        ...step,
        title: translate(`onboarding.tours.${key}.title`, { defaultValue: step.title }),
        description: translate(`onboarding.tours.${key}.description`, { defaultValue: step.description }),
      };
    }),
  };
}
