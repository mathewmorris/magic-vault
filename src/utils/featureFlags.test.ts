import { afterEach, describe, expect, it } from "@jest/globals";

import { flagEnvName, isFeatureEnabled, parseFlag } from "./featureFlags";

describe("parseFlag", () => {
  it.each(["true", "TRUE", " 1 ", "on", "Yes"])("treats %p as on", (value) => {
    expect(parseFlag(value)).toBe(true);
  });

  it.each([undefined, null, "", "false", "0", "off", "nope"])("treats %p as off", (value) => {
    expect(parseFlag(value)).toBe(false);
  });
});

describe("isFeatureEnabled", () => {
  const original = process.env.NEXT_PUBLIC_FEATURE_AI_SCAN;
  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_FEATURE_AI_SCAN;
    else process.env.NEXT_PUBLIC_FEATURE_AI_SCAN = original;
  });

  it("is off by default", () => {
    delete process.env.NEXT_PUBLIC_FEATURE_AI_SCAN;
    expect(isFeatureEnabled("aiScan")).toBe(false);
  });

  it("reads the env variable", () => {
    process.env.NEXT_PUBLIC_FEATURE_AI_SCAN = "true";
    expect(isFeatureEnabled("aiScan")).toBe(true);
    expect(flagEnvName("aiScan")).toBe("NEXT_PUBLIC_FEATURE_AI_SCAN");
  });
});

describe("aiScanDebug", () => {
  const original = process.env.NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG;
  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG;
    else process.env.NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG = original;
  });

  it("is off by default and separate from aiScan", () => {
    delete process.env.NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG;
    expect(isFeatureEnabled("aiScanDebug")).toBe(false);
  });

  it("reads its own env variable", () => {
    process.env.NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG = "on";
    expect(isFeatureEnabled("aiScanDebug")).toBe(true);
    expect(flagEnvName("aiScanDebug")).toBe("NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG");
  });
});

describe("scanReview", () => {
  const original = {
    review: process.env.NEXT_PUBLIC_FEATURE_SCAN_REVIEW,
    ai: process.env.NEXT_PUBLIC_FEATURE_AI_SCAN,
  };
  afterEach(() => {
    if (original.review === undefined) delete process.env.NEXT_PUBLIC_FEATURE_SCAN_REVIEW;
    else process.env.NEXT_PUBLIC_FEATURE_SCAN_REVIEW = original.review;
    if (original.ai === undefined) delete process.env.NEXT_PUBLIC_FEATURE_AI_SCAN;
    else process.env.NEXT_PUBLIC_FEATURE_AI_SCAN = original.ai;
  });

  it("follows aiScan while unset, so it's off where the AI scanner is (production)", () => {
    // Arrange
    delete process.env.NEXT_PUBLIC_FEATURE_SCAN_REVIEW;

    // Act
    delete process.env.NEXT_PUBLIC_FEATURE_AI_SCAN;
    const offWithScanner = isFeatureEnabled("scanReview");
    process.env.NEXT_PUBLIC_FEATURE_AI_SCAN = "true";
    const onWithScanner = isFeatureEnabled("scanReview");

    // Assert
    expect(offWithScanner).toBe(false);
    expect(onWithScanner).toBe(true);
  });

  it("its own variable wins when set", () => {
    // Arrange
    process.env.NEXT_PUBLIC_FEATURE_AI_SCAN = "true";
    process.env.NEXT_PUBLIC_FEATURE_SCAN_REVIEW = "off";

    // Act, Assert
    expect(isFeatureEnabled("scanReview")).toBe(false);
    process.env.NEXT_PUBLIC_FEATURE_AI_SCAN = "false";
    process.env.NEXT_PUBLIC_FEATURE_SCAN_REVIEW = "on";
    expect(isFeatureEnabled("scanReview")).toBe(true);
  });
});
