// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Field, Input } from "../../src/components/ui/Input";

it("associates a visible Arabic field label with its input", () => {
  render(<Field label="اسم الدخول" htmlFor="setup-username">
    <Input id="setup-username" />
  </Field>);
  expect(screen.getByRole("textbox", { name: "اسم الدخول" })).toHaveAttribute("id", "setup-username");
});

it("gives empty date fields an Arabic day-month-year hint while preserving the ISO value", () => {
  const { rerender } = render(<Input type="date" aria-label="موعد السداد" value="" readOnly />);
  const date = screen.getByLabelText("موعد السداد");
  expect(date).toHaveAttribute("lang", "ar-EG");
  expect(date).toHaveAttribute("data-date-hint", "يوم/شهر/سنة");
  rerender(<Input type="date" aria-label="موعد السداد" value="2026-12-03" readOnly />);
  expect(date).toHaveValue("2026-12-03");
  expect(date).not.toHaveAttribute("data-date-hint");
});
