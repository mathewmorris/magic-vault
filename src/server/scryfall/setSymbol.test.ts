import { clearSetSymbolCache, fetchSetSymbol } from "./setSymbol";

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="M0 0h32v32H0z"/></svg>';

function fakeFetch(answers: Record<string, () => Response>) {
  return jest.fn((url: string) => {
    const answer = answers[url];
    return Promise.resolve(answer ? answer() : new Response("nope", { status: 404 }));
  }) as unknown as jest.Mock & typeof fetch;
}

const setJson = (uri: string) => () => Response.json({ object: "set", code: "m11", icon_svg_uri: uri });

beforeEach(() => clearSetSymbolCache());

describe("fetchSetSymbol", () => {
  test("looks the set up, then fetches its symbol, with our User-Agent", async () => {
    const fetchImpl = fakeFetch({
      "https://api.scryfall.com/sets/m11": setJson("https://svgs.scryfall.io/sets/m11.svg?1"),
      "https://svgs.scryfall.io/sets/m11.svg?1": () => new Response(SVG),
    });
    await expect(fetchSetSymbol("M11", fetchImpl)).resolves.toEqual({ status: "ok", svg: SVG });
    const [, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)["User-Agent"]).toMatch(/^MagicVault/);
  });

  test("keeps the answer, so a set is fetched once", async () => {
    const fetchImpl = fakeFetch({
      "https://api.scryfall.com/sets/m11": setJson("https://svgs.scryfall.io/sets/m11.svg"),
      "https://svgs.scryfall.io/sets/m11.svg": () => new Response(SVG),
    });
    await fetchSetSymbol("m11", fetchImpl);
    await fetchSetSymbol("m11", fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("never calls out for a code that isn't one", async () => {
    const fetchImpl = fakeFetch({});
    await expect(fetchSetSymbol("../cards", fetchImpl)).resolves.toEqual({ status: "not-found" });
    await expect(fetchSetSymbol("toolongcode", fetchImpl)).resolves.toEqual({ status: "not-found" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test("only fetches symbols from Scryfall's symbol host", async () => {
    const fetchImpl = fakeFetch({ "https://api.scryfall.com/sets/m11": setJson("https://evil.example/m11.svg") });
    await expect(fetchSetSymbol("m11", fetchImpl)).resolves.toEqual({ status: "not-found" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test("turns away an SVG with script or outside links", async () => {
    for (const bad of [
      '<svg><script>alert(1)</script></svg>',
      '<svg onload="alert(1)"></svg>',
      '<svg><image href="https://evil.example/x.png"/></svg>',
      "<html>not an svg</html>",
    ]) {
      clearSetSymbolCache();
      const fetchImpl = fakeFetch({
        "https://api.scryfall.com/sets/m11": setJson("https://svgs.scryfall.io/sets/m11.svg"),
        "https://svgs.scryfall.io/sets/m11.svg": () => new Response(bad),
      });
      await expect(fetchSetSymbol("m11", fetchImpl)).resolves.toEqual({ status: "not-found" });
    }
  });

  test("a set Scryfall doesn't know is not found; an outage is an error, tried again next time", async () => {
    await expect(fetchSetSymbol("zzz", fakeFetch({}))).resolves.toEqual({ status: "not-found" });
    const down = fakeFetch({ "https://api.scryfall.com/sets/m11": () => new Response("", { status: 503 }) });
    await expect(fetchSetSymbol("m11", down)).resolves.toEqual({ status: "error" });
    const up = fakeFetch({
      "https://api.scryfall.com/sets/m11": setJson("https://svgs.scryfall.io/sets/m11.svg"),
      "https://svgs.scryfall.io/sets/m11.svg": () => new Response(SVG),
    });
    await expect(fetchSetSymbol("m11", up)).resolves.toEqual({ status: "ok", svg: SVG });
  });

  test("a network failure is an error", async () => {
    const fetchImpl = jest.fn(() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
    await expect(fetchSetSymbol("m11", fetchImpl)).resolves.toEqual({ status: "error" });
  });
});
