import { siteUrl } from "./siteUrl";

describe("siteUrl", () => {
  test("uses the production domain on Vercel production", () => {
    expect(
      siteUrl({
        VERCEL: "1",
        VERCEL_ENV: "production",
        VERCEL_PROJECT_PRODUCTION_URL: "magic-vault.mathewmorris.com",
        VERCEL_URL: "magic-vault-abc123-magicians.vercel.app",
      }).href,
    ).toBe("https://magic-vault.mathewmorris.com/");
  });

  test("uses the deployment's own URL on a Vercel preview", () => {
    expect(
      siteUrl({
        VERCEL: "1",
        VERCEL_ENV: "preview",
        VERCEL_PROJECT_PRODUCTION_URL: "magic-vault.mathewmorris.com",
        VERCEL_URL: "magic-vault-abc123-magicians.vercel.app",
      }).href,
    ).toBe("https://magic-vault-abc123-magicians.vercel.app/");
  });

  test("uses NEXTAUTH_URL's origin off Vercel", () => {
    expect(siteUrl({ NEXTAUTH_URL: "https://vault.example.com/api/auth" }).href).toBe(
      "https://vault.example.com/",
    );
  });

  test("falls back to localhost", () => {
    expect(siteUrl({}).href).toBe("http://localhost:3000/");
    expect(siteUrl({ PORT: "4000", NEXTAUTH_URL: "not a url" }).href).toBe("http://localhost:4000/");
  });
});
