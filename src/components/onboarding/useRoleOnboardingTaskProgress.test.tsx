import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { RoleOnboardingTask } from "@/lib/roleOnboarding";
import type { RoleOnboardingProgressPatch } from "@/utils/api";
import { useRoleOnboardingTaskProgress } from "./useRoleOnboardingTaskProgress";

const tasks = [
  { id: "lab.results", title: "Проверьте результаты", description: "", href: "/lab/results", actionLabel: "Открыть" },
  { id: "lab.direct-channel", title: "Настройте прямые обращения", description: "", href: "/lab/direct", actionLabel: "Открыть" },
] satisfies RoleOnboardingTask[];

describe("useRoleOnboardingTaskProgress", () => {
  it("distinguishes a user confirmation from a system verification", () => {
    const persist = vi.fn<(patch: RoleOnboardingProgressPatch) => void>();
    const { result, rerender } = renderHook(
      ({ completedSteps }) => useRoleOnboardingTaskProgress({ tasks, completedSteps, persist }),
      { initialProps: { completedSteps: [] as string[] } },
    );

    act(() => result.current.markTaskConfirmed(tasks[0]));
    expect(persist).toHaveBeenCalledWith({ completedStep: "lab.results", currentStep: "checklist" });
    expect(result.current.isTaskConfirmed("lab.results")).toBe(false);

    rerender({ completedSteps: ["lab.results"] });
    expect(result.current.isTaskConfirmed("lab.results")).toBe(true);
    expect(result.current.isTaskVerified("lab.results")).toBe(false);
    expect(result.current.isTaskDone("lab.results")).toBe(true);
    expect(result.current.completedCount).toBe(1);
  });

  it("accepts only verified signals for tasks present in the active role", () => {
    const persist = vi.fn<(patch: RoleOnboardingProgressPatch) => void>();
    const { result, rerender } = renderHook(
      ({ completedSteps }) => useRoleOnboardingTaskProgress({ tasks, completedSteps, persist }),
      { initialProps: { completedSteps: [] as string[] } },
    );

    act(() => {
      window.dispatchEvent(new CustomEvent("dentvision:onboarding:task-verified", { detail: { taskId: "lab.results" } }));
      window.dispatchEvent(new CustomEvent("dentvision:onboarding:task-verified", { detail: { taskId: "clinic.finance" } }));
      window.dispatchEvent(new CustomEvent("dentvision:onboarding:task-verified", { detail: { taskId: "verified.lab.results" } }));
    });

    expect(persist).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenCalledWith({ completedStep: "verified.lab.results", currentStep: "checklist" });
    rerender({ completedSteps: ["verified.lab.results"] });
    expect(result.current.isTaskVerified("lab.results")).toBe(true);
    expect(result.current.isTaskConfirmed("lab.results")).toBe(false);
    expect(result.current.completedCount).toBe(1);
  });

  it("does not overwrite an existing verification with a manual confirmation", () => {
    const persist = vi.fn<(patch: RoleOnboardingProgressPatch) => void>();
    const { result } = renderHook(() => useRoleOnboardingTaskProgress({
      tasks,
      completedSteps: ["verified.lab.results"],
      persist,
    }));

    act(() => result.current.markTaskConfirmed(tasks[0]));
    expect(persist).not.toHaveBeenCalled();
    expect(result.current.nextTask?.id).toBe("lab.direct-channel");
  });
});
