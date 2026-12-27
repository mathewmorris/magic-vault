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

describe.each([
  ["scanReview", "NEXT_PUBLIC_FEATURE_SCAN_REVIEW"],
  ["deckRunV2", "NEXT_PUBLIC_FEATURE_DECK_RUN_V2"],
  ["plainSleeves", "NEXT_PUBLIC_FEATURE_PLAIN_SLEEVES"],
  ["deckCardImages", "NEXT_PUBLIC_FEATURE_DECK_CARD_IMAGES"],
  ["deckFoil", "NEXT_PUBLIC_FEATURE_DECK_FOIL"],
  ["deckStacks", "NEXT_PUBLIC_FEATURE_DECK_STACKS"],
  ["judgeAsk", "NEXT_PUBLIC_FEATURE_JUDGE_ASK"],
  ["deckToCollection", "NEXT_PUBLIC_FEATURE_DECK_TO_COLLECTION"],
  ["deckCombos", "NEXT_PUBLIC_FEATURE_DECK_COMBOS"],
  ["updateNotice", "NEXT_PUBLIC_FEATURE_UPDATE_NOTICE"],
  ["deckCopies", "NEXT_PUBLIC_FEATURE_DECK_COPIES"],
  ["deckAddCopies", "NEXT_PUBLIC_FEATURE_DECK_ADD_COPIES"],
  ["copyTracking", "NEXT_PUBLIC_FEATURE_COPY_TRACKING"],
  ["magicDrawer", "NEXT_PUBLIC_FEATURE_MAGIC_DRAWER"],
] as const)("%s", (flag, envName) => {
  const original = {
    own: process.env[envName],
    debug: process.env.NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG,
    ai: process.env.NEXT_PUBLIC_FEATURE_AI_SCAN,
  };
  const restore = (name: string, value: string | undefined) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };
  afterEach(() => {
    restore(envName, original.own);
    restore("NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG", original.debug);
    restore("NEXT_PUBLIC_FEATURE_AI_SCAN", original.ai);
  });

  it("follows aiScanDebug while unset, so it's off in production even with the AI scanner on", () => {
    // Arrange: production has the AI scanner on and no debug flag.
    delete process.env[envName];
    process.env.NEXT_PUBLIC_FEATURE_AI_SCAN = "true";

    // Act
    delete process.env.NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG;
    const production = isFeatureEnabled(flag);
    process.env.NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG = "true";
    const preview = isFeatureEnabled(flag);

    // Assert
    expect(production).toBe(false);
    expect(preview).toBe(true);
  });

  it("its own variable wins when set", () => {
    // Arrange
    process.env.NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG = "true";
    process.env[envName] = "off";

    // Act, Assert
    expect(isFeatureEnabled(flag)).toBe(false);
    process.env.NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG = "false";
    process.env[envName] = "on";
    expect(isFeatureEnabled(flag)).toBe(true);
  });
});

describe("themes", () => {
  const original = {
    own: process.env.NEXT_PUBLIC_FEATURE_THEMES,
    debug: process.env.NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG,
  };
  const restore = (name: string, value: string | undefined) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };
  afterEach(() => {
    restore("NEXT_PUBLIC_FEATURE_THEMES", original.own);
    restore("NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG", original.debug);
  });

  it("is on while unset, in production and previews alike", () => {
    // Arrange
    delete process.env.NEXT_PUBLIC_FEATURE_THEMES;

    // Act
    delete process.env.NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG;
    const production = isFeatureEnabled("themes");
    process.env.NEXT_PUBLIC_FEATURE_AI_SCAN_DEBUG = "true";
    const preview = isFeatureEnabled("themes");
    process.env.NEXT_PUBLIC_FEATURE_THEMES = " ";
    const blank = isFeatureEnabled("themes");

    // Assert
    expect(production).toBe(true);
    expect(preview).toBe(true);
    expect(blank).toBe(true);
  });

  it("can still be turned off with its own variable", () => {
    // Arrange
    process.env.NEXT_PUBLIC_FEATURE_THEMES = "off";

    // Act, Assert
    expect(isFeatureEnabled("themes")).toBe(false);
    expect(flagEnvName("themes")).toBe("NEXT_PUBLIC_FEATURE_THEMES");
  });
});
