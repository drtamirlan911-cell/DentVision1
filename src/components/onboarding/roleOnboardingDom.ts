import type { RoleOnboardingTask } from "@/lib/roleOnboarding";

/** Return the visible wizard task for a three-step setup flow. */
export function taskAt(tasks: readonly RoleOnboardingTask[], index: number): RoleOnboardingTask | null {
  if (!tasks.length) return null;
  if (index === 0) return tasks[0];
  if (index === 1) return tasks[1] || tasks[0];
  return tasks[tasks.length - 1];
}

/** Resolve an onboarding-tour anchor only when it is present in the viewport. */
export function findVisibleTourTarget(selector: string): HTMLElement | null {
  if (typeof document === "undefined" || typeof window === "undefined") return null;
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  if (rect.right <= 0 || rect.left >= window.innerWidth || rect.bottom <= 0 || rect.top >= window.innerHeight) return null;
  return element;
}
