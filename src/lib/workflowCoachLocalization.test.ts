import { describe, expect, it } from "vitest";

import ru from "../locales/ru.json";
import en from "../locales/en.json";
import kz from "../locales/kz.json";

const topics = [
  "diagnosticReferral",
  "medicalLabDirect",
  "medicalLabRelease",
  "dentalLabProduction",
  "supplierSale",
  "supplierReturns",
  "supplierDelivery",
  "employerPipeline",
  "academyCourse",
  "cashierPayment",
  "clinicAccounting",
  "clinicSchedule",
  "clinicPatientRecord",
] as const;

const sharedKeys = ["eyebrow", "expand", "collapse", "important", "disclaimer"] as const;
const topicKeys = ["title", "summary", "step1Title", "step1Detail", "step2Title", "step2Detail", "step3Title", "step3Detail", "step4Title", "step4Detail", "warning"] as const;

describe("contextual workflow guide translations", () => {
  it.each([
    ["Russian", ru.onboarding.coach],
    ["English", en.onboarding.coach],
    ["Kazakh", kz.onboarding.coach],
  ])("provides complete %s text for every contextual workflow", (_language, coach) => {
    for (const key of sharedKeys) {
      expect(coach[key], key).toEqual(expect.any(String));
      expect(coach[key]).not.toBe("");
    }
    for (const topic of topics) {
      for (const key of topicKeys) {
        const value = coach[topic]?.[key];
        expect(value, `${topic}.${key}`).toEqual(expect.any(String));
        expect(value).not.toBe("");
      }
    }
  });
});
