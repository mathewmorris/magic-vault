import { renderToStaticMarkup } from "react-dom/server";

jest.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

let host = "magic-vault-git-x-magicians.vercel.app";
jest.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host })),
}));

import PreviewLoginPage from "./page";

const env = process.env as Record<string, string | undefined>;
const original = { VERCEL_ENV: env.VERCEL_ENV, PREVIEW_LOGIN: env.PREVIEW_LOGIN };

function setEnv(key: keyof typeof original, value: string | undefined) {
  if (value === undefined) delete env[key];
  else env[key] = value;
}

afterEach(() => {
  setEnv("VERCEL_ENV", original.VERCEL_ENV);
  setEnv("PREVIEW_LOGIN", original.PREVIEW_LOGIN);
  host = "magic-vault-git-x-magicians.vercel.app";
});

describe("Preview login page", () => {
  test.each([
    ["the production deploy", "production", "on"],
    ["a local production build", undefined, undefined],
    ["the homelab with a copied preview .env", "preview", undefined],
    ["a preview with the flag set to something else", "preview", "true"],
  ])("is a 404 on %s", async (_label, vercelEnv, flag) => {
    setEnv("VERCEL_ENV", vercelEnv);
    setEnv("PREVIEW_LOGIN", flag);
    await expect(PreviewLoginPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  test("is a 404 on the production domain even if the env says preview", async () => {
    setEnv("VERCEL_ENV", "preview");
    setEnv("PREVIEW_LOGIN", "on");
    host = "magic-vault.mathewmorris.com";
    await expect(PreviewLoginPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  test("lists the four test users on previews", async () => {
    setEnv("VERCEL_ENV", "preview");
    setEnv("PREVIEW_LOGIN", "on");
    const html = renderToStaticMarkup(await PreviewLoginPage());

    for (const name of ["Nova", "Casey", "Dana", "Vic"]) {
      expect(html).toContain(`Sign in as ${name}`);
    }
    expect(html.match(/action="\/api\/preview-login"/g)).toHaveLength(4);
    expect(html).toContain("Browse signed out");
  });
});
