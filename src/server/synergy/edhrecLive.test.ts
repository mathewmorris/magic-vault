/**
 * Asks the real EDHREC, so it's skipped unless you switch it on:
 *
 *   npm run test:edhrec      (or set EDHREC_LIVE=1)
 *
 * Every other test uses made-up answers, so this is the one that notices when
 * EDHREC changes its pages. Run it when picks look wrong or missing, or when
 * you change that feature. It makes two requests, one per kind of page we
 * read, and never retries. Never set EDHREC_LIVE in a workflow that runs on
 * PRs; .github/workflows/edhrec-check.yml runs it by hand.
 */
import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";

import { synergyFor } from "~/server/judgeCall/ask/edhrec";
import { clearSynergyCaches, findSynergyPicks } from "./sources";

const describeLive = process.env.EDHREC_LIVE === "1" ? describe : describe.skip;

describeLive("the real EDHREC", () => {
  const realFetch = global.fetch;
  let answers: number[] = [];

  beforeEach(() => {
    answers = [];
    clearSynergyCaches();
    global.fetch = async (...args: Parameters<typeof fetch>) => {
      const response = await realFetch(...args);
      answers.push(response.status);
      return response;
    };
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  /** Says in plain words when EDHREC itself is the problem, before the checks on what it sent. */
  function expectAnAnswer() {
    const status = answers.at(-1);
    if (status === undefined) throw new Error("EDHREC didn't answer: no connection, or it took too long.");
    if ([401, 403, 429].includes(status)) {
      throw new Error(
        `EDHREC refused us (${status}). It's turning this machine away, so this says nothing about our code. ` +
          "Try once from another network, and don't keep asking.",
      );
    }
    if (status !== 200) throw new Error(`EDHREC answered ${status}. Its page may have moved, or the site is having trouble.`);
  }

  test("a commander's page still gives a deck its picks", async () => {
    const picks = await findSynergyPicks(["Muldrotha, the Gravetide"], []);
    expectAnAnswer();
    expect(picks?.length).toBeGreaterThan(0);
    expect(picks?.[0]).toMatchObject({ name: expect.any(String) });
  }, 20_000);

  test("a card's page still gives Judge Call its lists", async () => {
    const result = await synergyFor("Sol Ring", { asCommander: false });
    expectAnAnswer();
    expect(result).toMatchObject({ status: "ok", asCommander: false });
  }, 20_000);
});
