import { test, expect, type APIRequestContext } from "@playwright/test";

// App icons: the iPhone Home Screen icon (apple-touch-icon), the web app
// manifest and its icons. Checks the head tags point at them, every file is
// served as a PNG of the size it claims with no transparency, and the icon
// still opens in the browser (no full-screen app mode). No sign-in needed.
//
// E2E_LOOK_SHOTS=1 prints a picture of the served icons to the log as an
// E2E_IMAGE line, and E2E_SHOTS=<dir> saves it as a file.

const SHOTS = process.env.E2E_SHOTS;
const PRINT_SHOTS = process.env.E2E_LOOK_SHOTS === "1";

type ManifestIcon = { src: string; sizes: string; type: string; purpose?: string };

/** Width, height and color type from a PNG's header. */
function pngHeader(body: Buffer) {
  const signature = body.subarray(0, 8).toString("hex");
  expect(signature, "PNG signature").toBe("89504e470d0a1a0a");
  return { width: body.readUInt32BE(16), height: body.readUInt32BE(20), colorType: body[25] };
}

async function expectPng(request: APIRequestContext, url: string, size: number) {
  const response = await request.get(url);
  expect(response.status(), `${url} status`).toBe(200);
  expect(response.headers()["content-type"], `${url} content type`).toContain("image/png");
  const png = pngHeader(await response.body());
  expect({ width: png.width, height: png.height }, `${url} size`).toEqual({ width: size, height: size });
  // 2 = RGB. 6 (RGBA) would let iOS show black behind see-through corners.
  expect(png.colorType, `${url} color type`).toBe(2);
}

test.describe("app icons", () => {
  test("the page links the Home Screen icon, title and manifest", async ({ page }) => {
    await page.goto("/");
    const apple = page.locator('head link[rel="apple-touch-icon"]');
    await expect(apple).toHaveCount(1);
    await expect(apple).toHaveAttribute("href", /\/apple-touch-icon\.png/);
    await expect(apple).toHaveAttribute("sizes", "180x180");
    // Next may stream these in after the head has gone out, so look anywhere.
    await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute(
      "content",
      "Magic Vault",
    );
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", /\/manifest\.webmanifest/);
    // Still opens in the browser, as before.
    await expect(page.locator('meta[name="mobile-web-app-capable"]')).toHaveCount(0);
    await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveCount(0);
  });

  test("apple-touch-icon is a 180px PNG with no transparency", async ({ request }) => {
    await expectPng(request, "/apple-touch-icon.png", 180);
  });

  test("manifest names Magic Vault and every icon it lists is served", async ({ request }) => {
    const response = await request.get("/manifest.webmanifest");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("application/manifest+json");
    const manifest = (await response.json()) as {
      name: string;
      short_name: string;
      display: string;
      start_url: string;
      icons: ManifestIcon[];
    };
    expect(manifest.name).toBe("Magic Vault");
    expect(manifest.short_name).toBe("Magic Vault");
    expect(manifest.display).toBe("browser");
    expect(manifest.start_url).toBe("/");

    const sizes = (purpose: string) =>
      manifest.icons.filter((icon) => (icon.purpose ?? "any") === purpose).map((icon) => icon.sizes).sort();
    expect(sizes("any")).toEqual(["192x192", "512x512"]);
    expect(sizes("maskable")).toEqual(["192x192", "512x512"]);

    for (const icon of manifest.icons) {
      expect(icon.type).toBe("image/png");
      await expectPng(request, icon.src, Number(icon.sizes.split("x")[0]));
    }
  });

  test("picture of the served icons", async ({ page, baseURL }) => {
    test.skip(!SHOTS && !PRINT_SHOTS, "only when shots are asked for");
    const at = (path: string) => new URL(path, baseURL).toString();
    // A stand-in Home Screen: iOS rounds the corners at about 22.5%.
    await page.setViewportSize({ width: 820, height: 330 });
    const homeScreen = `
      <body style="margin:0;background:linear-gradient(#b7c3d3,#8f9db1);font:13px -apple-system,system-ui,sans-serif;color:#fff">
        <div style="display:flex;align-items:flex-end;gap:40px;padding:36px">
          ${[
            ["/apple-touch-icon.png", 180, "180 (iPhone)"],
            ["/icons/icon-192.png", 120, "Home Screen"],
            ["/icons/icon-maskable-512.png", 60, "60"],
            ["/icons/icon-512.png", 40, "40"],
          ]
            .map(
              ([src, size, label]) => `
            <figure style="margin:0;text-align:center">
              <img src="${at(String(src))}" width="${size}" height="${size}"
                style="display:block;border-radius:${Number(size) * 0.225}px" />
              <figcaption style="margin-top:8px;text-shadow:0 1px 2px #0006">${label}</figcaption>
            </figure>`,
            )
            .join("")}
          <figure style="margin:0;text-align:center">
            <img src="${at("/icons/icon-maskable-192.png")}" width="120" height="120"
              style="display:block;border-radius:50%" />
            <figcaption style="margin-top:8px;text-shadow:0 1px 2px #0006">Android round</figcaption>
          </figure>
        </div>
      </body>`;
    // Served from the app's own address. On a blank page (setContent) the icons
    // count as another site's, and the browser keeps back the cookie that gets
    // CI into a preview.
    await page.route("**/home-screen", (route) => route.fulfill({ contentType: "text/html", body: homeScreen }));
    await page.goto("/home-screen");
    await page.waitForFunction(() => [...document.images].every((img) => img.complete && img.naturalWidth > 0));
    const image = await page.screenshot({ type: "png", ...(SHOTS ? { path: `${SHOTS}/app-icons.png` } : {}) });
    if (PRINT_SHOTS) console.log(`E2E_IMAGE app-icons data:image/png;base64,${image.toString("base64")}`);
  });
});
