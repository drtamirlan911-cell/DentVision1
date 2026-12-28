import { describe, expect, it } from "vitest";

import en from "../locales/en.json";
import kz from "../locales/kz.json";
import ru from "../locales/ru.json";
import type { RoleOnboardingScenario } from "./roleOnboarding";
import { localizeRoleOnboardingScenario, type OnboardingTranslate } from "./roleOnboardingLocalization";

const scenario: RoleOnboardingScenario = {
  key: "clinic:owner",
  roleKey: "owner",
  roleLabel: "Владелец",
  title: "Russian title",
  description: "Russian description",
  benefits: ["Russian benefit", "Second benefit", "Third benefit"],
  setupIntro: "Russian setup",
  tasks: [{
    id: "clinic.profile",
    title: "Russian task",
    description: "Russian task description",
    href: "/crm/clinic-settings",
    actionLabel: "Открыть раздел",
  }],
  tour: [{
    target: "[data-onboarding='workspace-switcher']",
    title: "Russian tour title",
    description: "Russian tour description",
  }],
};

function translator(values: Record<string, string>): OnboardingTranslate {
  return (key, options) => {
    const value = values[key] || options?.defaultValue || key;
    return value.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(options?.[name] ?? ""));
  };
}

function localeTranslator(resource: unknown): OnboardingTranslate {
  return (key, options) => {
    const value = key.split(".").reduce<unknown>((current, part) => {
      if (!current || typeof current !== "object") return undefined;
      return (current as Record<string, unknown>)[part];
    }, resource);
    const message = typeof value === "string" ? value : options?.defaultValue || key;
    return message.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(options?.[name] ?? ""));
  };
}

describe("role onboarding localization", () => {
  it("localizes role copy, tasks and visible tour steps", () => {
    const localized = localizeRoleOnboardingScenario(scenario, translator({
      "onboarding.roles.owner": "Clinic owner",
      "onboarding.scenarios.clinic.owner.title": "Run your clinic as one business",
      "onboarding.scenarios.clinic.owner.description": "A role-aware clinic workspace.",
      "onboarding.scenarios.clinic.owner.benefits.0": "Clinic and branches in one view",
      "onboarding.scenarios.clinic.owner.setup": "Review the clinic profile and team.",
      "onboarding.tasks.clinic.profile.title": "Review clinic profile",
      "onboarding.tasks.clinic.profile.description": "Keep real organisation details current.",
      "onboarding.tours.workspace-switcher.title": "Your workspace context",
      "onboarding.tours.workspace-switcher.description": "Review the active organisation and role.",
      "onboarding.openSection": "Open section",
    }));

    expect(localized.roleLabel).toBe("Clinic owner");
    expect(localized.title).toBe("Run your clinic as one business");
    expect(localized.description).toBe("A role-aware clinic workspace.");
    expect(localized.benefits[0]).toBe("Clinic and branches in one view");
    expect(localized.benefits[1]).toBe("Second benefit");
    expect(localized.setupIntro).toBe("Review the clinic profile and team.");
    expect(localized.tasks[0]).toMatchObject({
      title: "Review clinic profile",
      description: "Keep real organisation details current.",
      actionLabel: "Open section",
    });
    expect(localized.tour[0]).toMatchObject({
      title: "Your workspace context",
      description: "Review the active organisation and role.",
    });
  });

  it("uses translated family copy for roles without a specific override", () => {
    const localized = localizeRoleOnboardingScenario(scenario, translator({
      "onboarding.roles.owner": "Clinic owner",
      "onboarding.scenarioDefaults.clinic.title": "Your {{role}} workspace",
      "onboarding.scenarioDefaults.clinic.description": "Work within your current clinic permissions.",
      "onboarding.scenarioDefaults.clinic.benefits.0": "A clear route into daily work",
      "onboarding.scenarioDefaults.clinic.setup": "Confirm the active branch.",
    }));

    expect(localized.title).toBe("Your Clinic owner workspace");
    expect(localized.description).toBe("Work within your current clinic permissions.");
    expect(localized.benefits[0]).toBe("A clear route into daily work");
    expect(localized.setupIntro).toBe("Confirm the active branch.");
  });

  it.each([
    ["English", en, "Clinic owner", "Run your clinic as one business", "Review clinic profile", "Your workspace context"],
    ["Kazakh", kz, "Клиника иесі", "Клиниканы біртұтас бизнес ретінде басқарыңыз", "Клиника профилін тексеріңіз", "Жұмыс контекстіңіз"],
  ])("loads complete %s scenario, checklist and tour copy from the locale resources", (_language, resources, roleLabel, title, taskTitle, tourTitle) => {
    const localized = localizeRoleOnboardingScenario(scenario, localeTranslator(resources));
    expect(localized.roleLabel).toBe(roleLabel);
    expect(localized.title).toBe(title);
    expect(localized.tasks[0].title).toBe(taskTitle);
    expect(localized.tour[0].title).toBe(tourTitle);
    expect(localized.benefits).toHaveLength(3);
    expect(localized.setupIntro).not.toBe("Russian setup");
  });

  it("provides every translated accessibility label at the nested paths used by the component", () => {
    const paths = [
      "onboarding.welcome.roleSectionsFallback",
      "onboarding.tour.targetOffscreen",
      "onboarding.checklist.completedLabel",
      "onboarding.checklist.markCompleteLabel",
    ];
    for (const resources of [ru, en, kz]) {
      for (const key of paths) {
        const value = key.split(".").reduce<unknown>((current, part) => {
          if (!current || typeof current !== "object") return undefined;
          return (current as Record<string, unknown>)[part];
        }, resources);
        expect(value, key).toEqual(expect.any(String));
        expect(value).not.toBe(key);
      }
    }
  });

  it("preserves the source language when no locale entry exists", () => {
    const localized = localizeRoleOnboardingScenario(scenario, translator({}));
    expect(localized.title).toBe("Russian title");
    expect(localized.tasks[0].title).toBe("Russian task");
    expect(localized.tour[0].title).toBe("Russian tour title");
  });
});
