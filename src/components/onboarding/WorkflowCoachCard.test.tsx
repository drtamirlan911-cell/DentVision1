import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue || key,
  }),
}));

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: { children: ReactNode }) => <>{children}</>,
  motion: { div: "div" },
  useReducedMotion: () => false,
}));

import WorkflowCoachCard from "./WorkflowCoachCard";

const props = {
  topic: "medicalLabDirect",
  title: "Прямое обращение — ещё не заказ",
  summary: "Проверьте требования к выбранному тесту.",
  steps: [
    { title: "Регистрация", detail: "Создайте обращение, но не медицинское назначение." },
    { title: "Проверка", detail: "Убедитесь, что прямой заказ разрешён." },
    { title: "Контакт", detail: "Уточните подготовку клиента." },
    { title: "Заказ", detail: "Только после проверки создайте лабораторный заказ." },
  ],
  warning: "Прямое обращение не заменяет назначение врача.",
};

describe("WorkflowCoachCard", () => {
  it("keeps guidance compact until the user expands it", () => {
    render(<WorkflowCoachCard {...props} />);
    expect(screen.getByRole("heading", { name: props.title })).toBeInTheDocument();
    expect(screen.queryByText(props.steps[0].detail)).not.toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "Разобрать" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(props.steps[0].detail)).toBeInTheDocument();
    expect(screen.getByText(props.steps[3].detail)).toBeInTheDocument();
    expect(screen.getByText(props.warning)).toBeInTheDocument();
    expect(screen.getByText(/не выполняет операцию и не меняет её статус/i)).toBeInTheDocument();
  });

  it("collapses the explanation without losing the surrounding workspace", () => {
    render(<WorkflowCoachCard {...props} />);
    const toggle = screen.getByRole("button", { name: "Разобрать" });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "Свернуть" }));
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(props.steps[0].detail)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: props.title })).toBeInTheDocument();
  });
});
