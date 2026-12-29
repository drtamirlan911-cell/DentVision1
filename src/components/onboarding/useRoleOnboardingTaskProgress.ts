import { useEffect } from "react";

import type { RoleOnboardingTask } from "@/lib/roleOnboarding";
import type { RoleOnboardingProgressPatch } from "@/utils/api";

interface UseRoleOnboardingTaskProgressOptions {
  tasks: readonly RoleOnboardingTask[];
  completedSteps: readonly string[];
  persist: (patch: RoleOnboardingProgressPatch) => void;
  contextIdentity: string;
}

export function useRoleOnboardingTaskProgress({
  tasks,
  completedSteps,
  persist,
  contextIdentity,
}: UseRoleOnboardingTaskProgressOptions) {
  const isTaskVerified = (taskId: string) => completedSteps.includes("verified." + taskId);
  const isTaskConfirmed = (taskId: string) => completedSteps.includes(taskId);
  const isTaskDone = (taskId: string) => isTaskVerified(taskId) || isTaskConfirmed(taskId);

  useEffect(() => {
    const handleTaskVerified = (event: Event) => {
      const detail = (event as CustomEvent<{ taskId?: unknown; contextIdentity?: unknown }>).detail;
      const taskId = detail?.taskId;
      if (typeof taskId !== "string" || detail?.contextIdentity !== contextIdentity || !tasks.some((item) => item.id === taskId)) return;
      const verifiedId = "verified." + taskId;
      if (!completedSteps.includes(verifiedId)) {
        persist({ completedStep: verifiedId, currentStep: "checklist" });
      }
    };
    window.addEventListener("dentvision:onboarding:task-verified", handleTaskVerified);
    return () => window.removeEventListener("dentvision:onboarding:task-verified", handleTaskVerified);
  }, [tasks, completedSteps, persist, contextIdentity]);

  const markTaskConfirmed = (item: RoleOnboardingTask) => {
    if (!isTaskDone(item.id)) persist({ completedStep: item.id, currentStep: "checklist" });
  };

  return {
    isTaskVerified,
    isTaskDone,
    markTaskConfirmed,
    completedCount: tasks.filter((item) => isTaskDone(item.id)).length,
    nextTask: tasks.find((item) => !isTaskDone(item.id)),
  };
}
