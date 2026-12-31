import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { useAuthMock, getProgressMock, updateProgressMock } = vi.hoisted(() => ({
  useAuthMock: vi.fn(),
  getProgressMock: vi.fn(),
  updateProgressMock: vi.fn(),
}));

vi.mock("@/components/ui/ds/Button", () => ({
  Button: ({
    children,
    className,
    disabled,
    onClick,
    type,
    "aria-label": ariaLabel,
  }: {
    children?: ReactNode;
    className?: string;
    disabled?: boolean;
    onClick?: () => void;
    type?: "button" | "submit" | "reset";
    "aria-label"?: string;
  }) => <button type={type} className={className} disabled={disabled} onClick={onClick} aria-label={ariaLabel}>{children}</button>,
}));
vi.mock("@/store/auth.store", () => ({ useAuth: useAuthMock }));
vi.mock("@/iam", () => ({ useIam: () => ({ pages: ["schedule", "patients", "staff", "clinic-settings", "pricelist", "partners", "finance", "cashier", "diagnostics", "supplier", "shop", "school", "profile", "help", "employer", "admin", "security", "audit", "bi"] }) }));
vi.mock("@/utils/api", () => ({
  getRoleOnboardingProgress: getProgressMock,
  updateRoleOnboardingProgress: updateProgressMock,
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryFn }: { queryFn: () => Promise<unknown> }) => ({
    data: undefined,
    isFetched: true,
    isError: false,
  }),
  useQueryClient: () => ({
    setQueryData: vi.fn(),
    invalidateQueries: vi.fn(),
    getQueryData: vi.fn(),
  }),
}));
vi.mock("framer-motion", () => ({
  motion: { div: "div", section: "section", article: "article", aside: "aside", button: "button", span: "span" },
  AnimatePresence: ({ children }: { children: ReactNode }) => children,
  useReducedMotion: () => true,
}));
vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, options?: { defaultValue?: string }) => {
        const value = ({
          "onboarding.welcome.start": "Начать настройку",
          "onboarding.welcome.skip": "Пропустить знакомство",
          "onboarding.welcome.close": "Закрыть знакомство",
          "onboarding.welcome.firstSteps": "ПЕРВЫЕ ШАГИ",
          "onboarding.next": "Далее",
          "onboarding.setup.steps.workspace": "Рабочий контекст",
          "onboarding.setup.steps.cabinet": "Подготовка кабинета",
          "onboarding.setup.steps.firstAction": "Первое полезное действие",
        } as Record<string, string>)[key] || options?.defaultValue || key;
        return value.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String((options as Record<string, unknown> | undefined)?.[name] ?? ""));
      },
    }),
  };
});
vi.mock("react-router-dom", () => ({
  useLocation: () => ({ pathname: "/ai" }),
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

import { RoleOnboarding } from "./RoleOnboarding";

beforeEach(() => {
  useAuthMock.mockReturnValue({
    user: { id: "user-1", firstName: "Test" },
    isAuthenticated: true,
    activeWorkspace: { id: "CLINIC:clinic-1", scopeType: "CLINIC", scopeId: "clinic-1", organizationId: "org-1", name: "Клиника", roleKey: "clinic.owner", roleLabel: "Владелец" },
    effectiveRole: "OWNER",
    role: "owner",
    roleInfo: { label: "Владелец" },
    permissions: ["settings.manage", "staff.read", "billing.read", "appointments.read", "patients.read", "diagnostics.read", "lab.read"],
  });
  getProgressMock.mockResolvedValue({
    id: null, contextKey: "CLINIC:org-1:OWNER", roleKey: "OWNER", currentStep: "welcome",
    wizardStep: 0, tourStep: 0, completedSteps: [], welcomeDismissed: false, tourCompleted: false, updatedAt: null,
  });
  updateProgressMock.mockResolvedValue({});
});

describe("RoleOnboarding", () => {
  it("shows the welcome screen for a new active organization context", async () => {
    render(<RoleOnboarding />);
    await waitFor(() => expect(screen.getByRole("heading", { name: /управляйте клиникой/i })).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /начать настройку/i })).toBeInTheDocument();
    expect(screen.getByText(/показатели и финансы/i)).toBeInTheDocument();
    expect(screen.getByText("DENTVISION / WORKSPACE")).toBeInTheDocument();
    expect(screen.getByText("ПЕРВЫЕ ШАГИ")).toBeInTheDocument();
  });

  it("opens the role business guide and persists a learned process", async () => {
    render(<RoleOnboarding />);
    fireEvent.click(await screen.findByRole("button", { name: /изучить бизнес-процессы/i }));
    expect(await screen.findByRole("heading", { name: "Бизнес-процессы DentVision" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "От первого обращения до повторного визита" })).toBeInTheDocument();
    expect(screen.getByText(/Запись не равна состоявшемуся приёму|Созданная запись не равна состоявшемуся приёму/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /отметить как изученное/i }));
    await waitFor(() => expect(updateProgressMock).toHaveBeenCalledWith(expect.objectContaining({
      completedSteps: ["guide.clinic.patient-journey"],
      currentStep: "checklist",
    })));
    expect(screen.getByRole("heading", { name: "Мощность клиники: прайс, команда и расписание" })).toBeInTheDocument();
  });

  it("opens the role-specific three-step setup from the premium welcome screen", async () => {
    render(<RoleOnboarding />);
    fireEvent.click(await screen.findByRole("button", { name: /начать настройку/i }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Рабочий контекст" })).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /далее/i })).toBeInTheDocument();
  });

  it("does not carry a failed onboarding write into a different organization context", async () => {
    let rejectPreviousWrite!: (reason?: unknown) => void;
    const previousWrite = new Promise<unknown>((_resolve, reject) => {
      rejectPreviousWrite = reject;
    });
    updateProgressMock.mockReset();
    updateProgressMock
      .mockResolvedValueOnce({})
      .mockReturnValueOnce(previousWrite)
      .mockResolvedValueOnce({});

    const view = render(<RoleOnboarding />);
    fireEvent.click(await screen.findByRole("button", { name: /изучить бизнес-процессы/i }));
    await waitFor(() => expect(updateProgressMock).toHaveBeenCalledTimes(1));
    // Opening the guide persists its own setup state before learning is marked.
    expect(updateProgressMock.mock.calls[0][0]).toEqual(expect.objectContaining({
      currentStep: "setup",
      welcomeDismissed: true,
    }));

    fireEvent.click(await screen.findByRole("button", { name: /отметить как изученное/i }));
    await waitFor(() => expect(updateProgressMock).toHaveBeenCalledTimes(2));
    expect(updateProgressMock.mock.calls[1][0]).toEqual(expect.objectContaining({
      completedSteps: ["guide.clinic.patient-journey"],
    }));

    const previousAuth = useAuthMock.mock.results[useAuthMock.mock.results.length - 1]?.value;
    expect(previousAuth).toBeTruthy();
    useAuthMock.mockReturnValue({
      ...previousAuth,
      activeWorkspace: {
        ...previousAuth.activeWorkspace,
        id: "CLINIC:clinic-2",
        scopeId: "clinic-2",
        organizationId: "org-2",
        name: "Другая клиника",
      },
    });
    view.rerender(<RoleOnboarding />);

    fireEvent.click(await screen.findByRole("button", { name: /начать настройку/i }));
    await waitFor(() => expect(updateProgressMock).toHaveBeenCalledTimes(3));
    expect(updateProgressMock.mock.calls[2][0]).toEqual(expect.objectContaining({
      currentStep: "setup",
      wizardStep: 0,
    }));
    expect(updateProgressMock.mock.calls[2][0]).not.toHaveProperty("completedSteps");

    rejectPreviousWrite(new Error("Previous organization save failed"));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Рабочий контекст" })).toBeInTheDocument());
  });

  it("allows a user to skip the introduction without losing access to the workspace", async () => {
    render(<RoleOnboarding />);
    await waitFor(() => expect(screen.getByRole("button", { name: /закрыть знакомство/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /закрыть знакомство/i }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
