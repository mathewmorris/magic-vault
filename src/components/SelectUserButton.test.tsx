/**
 * @jest-environment jsdom
 */
import { render, screen } from "@testing-library/react";

import SelectUserButton from "./SelectUserButton";

test("is one Select user button that opens the picker without any script", () => {
  render(<SelectUserButton />);

  const button = screen.getByRole<HTMLButtonElement>("button", { name: "Select user" });

  expect(button.type).toBe("submit");
  expect(button.form?.getAttribute("action")).toBe("/preview-login");
  expect(button.form?.method).toBe("get");
});
