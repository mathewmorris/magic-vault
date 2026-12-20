/**
 * @jest-environment jsdom
 */
import { render } from "@testing-library/react";

import { LOOK_BACK, MAGIC_BACK_URL } from "~/utils/theme/cardBacks";
import { THEMES } from "~/utils/theme/themes";

import { CurrentLookBack, LookBack } from "./LookBacks";

describe("card backs per look", () => {
  test("one look gets the real Magic back and the others get their own sleeve", () => {
    expect(Object.values(LOOK_BACK).filter((back) => back === "magic")).toHaveLength(1);
    for (const { id } of THEMES) {
      const { container, unmount } = render(<LookBack look={id} />);
      const back = container.querySelector("[data-card-back]");
      expect(back?.getAttribute("data-card-back")).toBe(LOOK_BACK[id] === "magic" ? "magic" : id);
      unmount();
    }
  });

  test("the real back is Scryfall's picture", () => {
    const magic = THEMES.find(({ id }) => LOOK_BACK[id] === "magic");
    if (!magic) throw new Error("no look has the real back");
    const { container } = render(<LookBack look={magic.id} />);
    const back = container.querySelector<HTMLElement>('[data-card-back="magic"]');
    expect(back?.style.backgroundImage).toContain(MAGIC_BACK_URL);
  });

  test("the current-look back holds all three looks for the CSS to pick from", () => {
    const { container } = render(<CurrentLookBack />);
    const looks = Array.from(container.querySelectorAll(".card-back-look")).map((el) =>
      Array.from(el.classList).find((name) => name.startsWith("card-back-look-")),
    );
    expect(looks).toEqual(THEMES.map(({ id }) => `card-back-look-${id}`));
    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
  });

  test("two backs on one page don't share SVG ids", () => {
    const { container } = render(
      <>
        <CurrentLookBack />
        <CurrentLookBack />
      </>,
    );
    const ids = Array.from(container.querySelectorAll("[id]")).map((el) => el.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
