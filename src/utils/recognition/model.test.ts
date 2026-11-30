import { CARD_HEIGHT, TEXT_SCALE, textScaleFor } from "./model";

describe("textScaleFor", () => {
  test("a small card in the frame gets no bigger copy: blowing it up only blurs it", () => {
    expect(textScaleFor(600)).toBe(1);
    expect(textScaleFor(CARD_HEIGHT * 1.1)).toBe(1);
  });

  test("a card with more pixels than the flat card gets a copy that uses them", () => {
    expect(textScaleFor(1040)).toBeCloseTo(1040 / CARD_HEIGHT);
  });

  test("never bigger than TEXT_SCALE", () => {
    expect(textScaleFor(5000)).toBe(TEXT_SCALE);
  });
});
