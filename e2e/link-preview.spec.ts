import { test, expect, type APIRequestContext } from "@playwright/test";

// Link previews (what a chat app shows for a shared link). Crawlers don't run
// JS, so these read the server's HTML the way a crawler would, then check the
// preview image itself. Needs the cards from e2e/link-preview/seed-cards.mjs.
//
// E2E_SCRYFALL_IMAGES=off skips the "card picture is in the image" checks, for
// machines that can't reach cards.scryfall.io.

const GOBLIN_GRENADE = "c5dacb5a-68d7-4eb0-b3ba-b1b96a100d3c";
const DELVER = "6904ea20-e504-47da-95a0-08739fdde260";
const TEST_USERS = ["Nova", "Casey", "Dana", "Vic"];
const CRAWLER_UA = "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";
const scryfallImages = process.env.E2E_SCRYFALL_IMAGES !== "off";

/** All <meta property|name=... content=...> tags in the HTML. */
function metaTags(html: string): Map<string, string> {
  const tags = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/g)) {
    const key = /(?:property|name)="([^"]+)"/.exec(tag)?.[1];
    const content = /content="([^"]*)"/.exec(tag)?.[1];
    if (key && content !== undefined && !tags.has(key)) tags.set(key, decode(content));
  }
  return tags;
}

function decode(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

async function crawl(request: APIRequestContext, path: string) {
  const response = await request.get(path, { headers: { "User-Agent": CRAWLER_UA } });
  expect(response.status(), `${path} status`).toBe(200);
  return metaTags(await response.text());
}

/** Fetches a preview image by its absolute URL and checks it's a 1200x630 PNG. */
async function checkImage(request: APIRequestContext, url: string) {
  // The URL is absolute (crawlers need that). Fetch it from this server,
  // whatever origin it names.
  const { pathname, search } = new URL(url);
  const response = await request.get(pathname + search, { headers: { "User-Agent": CRAWLER_UA } });
  expect(response.status(), `${url} status`).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/png");
  const png = await response.body();
  // PNG header: width and height are big-endian at bytes 16 and 20.
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect(png.readUInt32BE(16)).toBe(1200);
  expect(png.readUInt32BE(20)).toBe(630);
  return png;
}

test.describe("link previews", () => {
  test("card page has a card preview a crawler can read", async ({ request }) => {
    const tags = await crawl(request, `/card/${GOBLIN_GRENADE}`);

    expect(tags.get("og:title")).toBe("Goblin Grenade");
    expect(tags.get("og:description")).toBe(
      "Goblin Grenade, Sorcery from Jumpstart 2022. Rules text, legality and printings.",
    );
    expect(tags.get("og:url")).toMatch(new RegExp(`^https?://[^/]+/card/${GOBLIN_GRENADE}$`));
    expect(tags.get("og:image")).toMatch(new RegExp(`^https?://[^/]+/card/${GOBLIN_GRENADE}/opengraph-image`));
    expect(tags.get("og:image:width")).toBe("1200");
    expect(tags.get("og:image:height")).toBe("630");
    expect(tags.get("og:image:type")).toBe("image/png");
    expect(tags.get("twitter:card")).toBe("summary_large_image");
    expect(tags.get("twitter:title")).toBe("Goblin Grenade");
    expect(tags.get("twitter:image")).toMatch(new RegExp(`/card/${GOBLIN_GRENADE}/twitter-image`));

    const withCard = await checkImage(request, tags.get("og:image")!);
    await checkImage(request, tags.get("twitter:image")!);

    if (scryfallImages) {
      // With the card picture in it the PNG is several hundred KB. The
      // text-only fallback (card image unreachable) is about 130 KB.
      expect(withCard.length).toBeGreaterThan(250_000);
    }
  });

  test("double-faced card previews its front face", async ({ request }) => {
    const tags = await crawl(request, `/card/${DELVER}`);
    expect(tags.get("og:title")).toBe("Delver of Secrets // Insectile Aberration");
    await checkImage(request, tags.get("og:image")!);
  });

  test("site pages share the default preview", async ({ request }) => {
    for (const path of ["/", "/about", "/search"]) {
      const tags = await crawl(request, path);
      expect(tags.get("og:site_name"), path).toBe("Magic Vault");
      expect(tags.get("og:image"), path).toMatch(/^https?:\/\/[^/]+\/opengraph-image/);
      expect(tags.get("twitter:card"), path).toBe("summary_large_image");
    }
    await checkImage(request, (await crawl(request, "/")).get("og:image")!);
  });

  test("a missing card still gives a page and no broken preview", async ({ request }) => {
    const response = await request.get("/card/00000000-0000-0000-0000-000000000000");
    expect(response.status()).toBe(404);
    const image = await request.get("/card/00000000-0000-0000-0000-000000000000/opengraph-image");
    expect(image.status()).toBe(200);
    expect(image.headers()["content-type"]).toBe("image/png");
  });

  // The card page itself still works for people, signed out and signed in.
  test("card page renders for a visitor", async ({ page }) => {
    const problems = watchPage(page);
    await page.goto(`/card/${GOBLIN_GRENADE}`);
    await expect(page.getByRole("heading", { name: "Goblin Grenade" })).toBeVisible();
    await expect(page).toHaveTitle("Goblin Grenade | Magic Vault");
    expect(problems).toEqual([]);
  });

  for (const name of TEST_USERS) {
    test(`card page renders for ${name}`, async ({ page }) => {
      test.skip(process.env.E2E_PREVIEW_LOGIN !== "on", "needs the preview test-user login");
      const problems = watchPage(page);
      await page.goto("/preview-login");
      await page.getByRole("button", { name: new RegExp(name) }).click();
      await page.waitForURL((url) => url.pathname === "/");
      await page.goto(`/card/${GOBLIN_GRENADE}`);
      await expect(page.getByRole("heading", { name: "Goblin Grenade" })).toBeVisible();
      await page.goto(`/card/${DELVER}`);
      await expect(page.getByRole("heading", { name: /Delver of Secrets/ })).toBeVisible();
      expect(problems).toEqual([]);
    });
  }
});

/** Collects page errors and failed same-origin requests (Scryfall images may be unreachable). */
function watchPage(page: import("@playwright/test").Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (err) => problems.push(`page error: ${err.message}`));
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.origin === new URL(page.url() || "http://x").origin && response.status() >= 500) {
      problems.push(`${response.status()} ${url.pathname}`);
    }
  });
  return problems;
}
