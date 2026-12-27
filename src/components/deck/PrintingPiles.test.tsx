/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";

import { type Slot, type SlotCopy } from "~/utils/copies/slots";
import PrintingPiles from "./PrintingPiles";

const copy = (copyId: string, setCode: string, extra: Partial<SlotCopy> = {}): SlotCopy => ({
  copyId,
  cardId: setCode,
  setCode,
  collectorNumber: "1",
  finish: "nonfoil",
  collectionName: "Binder",
  image: null,
  priceCents: null,
  ...extra,
});
const slots: Slot[] = [{ state: "here", copy: copy("a", "dom", { priceCents: 125 }) }];
const others = [{ ...copy("b", "m19", { finish: "foil", priceCents: 999 }), where: { kind: "free" as const } }];

describe("PrintingPiles", () => {
  test("shows each version, its own price, and swaps in the one you tap", () => {
    const onPick = jest.fn();
    render(<PrintingPiles name="Llanowar Elves" slots={slots} otherCopies={others} exactCardId={null} busy={false} onPick={onPick} />);

    expect(screen.getByTestId("drawer-pile").textContent).toContain("DOM 1 nonfoil · $1.25");
    fireEvent.click(screen.getByRole("button", { name: "M19 1 foil, 1 free" }));
    expect(screen.getByTestId("drawer-pile").textContent).toContain("M19 1 foil · $9.99");
    fireEvent.click(screen.getByRole("button", { name: "Swap in for DOM 1 nonfoil" }));

    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ copy: expect.objectContaining({ copyId: "b" }) as SlotCopy }));
  });

  test("a deck card that wants its exact printing doesn't offer another", () => {
    render(<PrintingPiles name="Llanowar Elves" slots={slots} otherCopies={others} exactCardId="dom" busy={false} onPick={jest.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "M19 1 foil, 1 free" }));

    expect(screen.queryByRole("button", { name: /Swap in/ })).toBeNull();
    expect(screen.getByTestId("drawer-pile").textContent).toContain("This deck wants its exact printing");
  });

  test("nothing when you own none", () => {
    const { container } = render(
      <PrintingPiles name="Llanowar Elves" slots={[{ state: "missing" }]} otherCopies={[]} exactCardId={null} busy={false} />,
    );
    expect(container.innerHTML).toBe("");
  });
});
