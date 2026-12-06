import { ASK_LIMITS, resetAskSlots, takeAskSlot } from "./askLimits";

beforeEach(() => resetAskSlots());

test("a few a minute, then a wait", () => {
  const now = 1_000_000;
  for (let i = 0; i < ASK_LIMITS.perMinute; i++) expect(takeAskSlot("u", now + i)).toBeNull();
  expect(takeAskSlot("u", now + 10)).toMatch(/minute/);
  expect(takeAskSlot("someone else", now + 10)).toBeNull();
  expect(takeAskSlot("u", now + 61_000)).toBeNull();
});

test("an hourly cap", () => {
  let now = 0;
  for (let i = 0; i < ASK_LIMITS.perHour; i++) {
    now += 11_000;
    expect(takeAskSlot("u", now)).toBeNull();
  }
  expect(takeAskSlot("u", now + 11_000)).toMatch(/hour/);
});
