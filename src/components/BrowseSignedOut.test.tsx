/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { signOut } from "next-auth/react";

import BrowseSignedOut from "./BrowseSignedOut";

jest.mock("next-auth/react", () => ({ signOut: jest.fn() }));

test("signs out and goes to the home page visitors see", () => {
  render(<BrowseSignedOut />);

  fireEvent.click(screen.getByRole("button", { name: "Browse signed out" }));

  expect(signOut).toHaveBeenCalledWith({ callbackUrl: "/" });
});
