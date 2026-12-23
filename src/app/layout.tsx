import { type Metadata } from "next";
import { Chakra_Petch, IBM_Plex_Mono, Manrope, Pixelify_Sans, Space_Grotesk } from "next/font/google";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import Image from "next/image";
import { Analytics } from "@vercel/analytics/react";

import AuthButton from "~/components/AuthButton";
import JudgeCall from "~/components/judgeCall/JudgeCall";
import SelectUserButton from "~/components/SelectUserButton";
import { githubConfigFor } from "~/server/judgeCall/config";
import SupportLink from "~/components/SupportLink";
import ThemeSwitcher from "~/components/theme/ThemeSwitcher";
import UpdateNotice from "~/components/updateNotice/UpdateNotice";
import { env } from "~/env";
import { getServerAuthSession } from "~/server/auth";
import { siteUrl } from "~/server/linkPreview/siteUrl";
import { isPreviewLoginOnHost } from "~/server/previewLogin/enabled";
import { currentBuildId } from "~/utils/buildId";
import { isFeatureEnabled } from "~/utils/featureFlags";
import {
  MODE_BOOT_SCRIPT,
  MODE_COOKIE,
  THEME_COOKIE,
  modeFromCookie,
  themeFromCookie,
} from "~/utils/theme/themes";
import "@mathewmorris/late-shift/css/all.css";
import "~/styles/globals.css";
import { Providers } from "./providers";

// Fonts for the three looks. Each one fills a font hook the Late Shift
// package reads (--ls-font-*), and the package picks them per look. Not preloaded,
// so a page only downloads the fonts its look uses. next/font needs literal
// options in each call, so they're written out rather than shared.
const chakra = Chakra_Petch({ subsets: ["latin"], display: "swap", preload: false, weight: ["400", "500", "600", "700"], variable: "--ls-font-chakra-petch" });
const plex = IBM_Plex_Mono({ subsets: ["latin"], display: "swap", preload: false, weight: ["400", "500", "600", "700"], variable: "--ls-font-ibm-plex-mono" });
const pixelify = Pixelify_Sans({ subsets: ["latin"], display: "swap", preload: false, weight: ["400", "500", "600", "700"], variable: "--ls-font-pixelify-sans" });
const manrope = Manrope({ subsets: ["latin"], display: "swap", preload: false, variable: "--ls-font-manrope" });
const grotesk = Space_Grotesk({ subsets: ["latin"], display: "swap", preload: false, variable: "--ls-font-space-grotesk" });
const themeFonts = [chakra, plex, pixelify, manrope, grotesk].map((font) => font.variable).join(" ");

const SITE_DESCRIPTION =
  "A web app for managing and playtesting your Magic the Gathering card collection.";

export const metadata: Metadata = {
  // Makes link preview URLs (og:image, og:url) absolute, which chat apps need.
  metadataBase: siteUrl(),
  title: "Magic Vault",
  description: SITE_DESCRIPTION,
  icons: {
    icon: "/favicon.ico",
    // iPhone Home Screen icon (scripts/app-icons/generate.py). Full bleed,
    // no transparency: iOS rounds the corners itself.
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  // The name under the Home Screen icon. capable stays false so the icon
  // still opens the site in Safari, as today (Next turns it on by default
  // when appleWebApp is set). See src/app/manifest.ts.
  appleWebApp: { title: "Magic Vault", capable: false },
  // The preview image itself comes from opengraph-image.tsx.
  openGraph: {
    type: "website",
    siteName: "Magic Vault",
    title: "Magic Vault",
    description: SITE_DESCRIPTION,
  },
  twitter: { card: "summary_large_image" },
};

type NavLink = { href: string; label: string };

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getServerAuthSession();

  // Previews have test users instead of accounts, so no Sign in or Sign out there.
  const pickUser = isPreviewLoginOnHost((await headers()).get("host"));

  // Themes flag off: the classic look, exactly as before.
  const themesOn = isFeatureEnabled("themes");
  const jar = await cookies();
  const theme = themesOn ? themeFromCookie(jar.get(THEME_COOKIE)?.value) : null;
  // Dark or light. No pick yet means follow the device, which the boot script
  // below sets before the page paints.
  const mode = theme ? modeFromCookie(jar.get(MODE_COOKIE)?.value) : null;

  // Signed-out users only see public pages plus the Sign in button. New
  // signed-in pages (like Scan) get added to the signed-in list.
  const navLinks: NavLink[] = session
    ? [
        { href: "/", label: "Home" },
        { href: "/search", label: "Search" },
        { href: "/collections", label: "My Collections" },
        { href: "/decks", label: "My Decks" },
        { href: "/scan", label: "Scan" },
        { href: "/about", label: "About" },
        { href: "/settings", label: "Settings" },
      ]
    : [
        { href: "/", label: "Home" },
        { href: "/search", label: "Search" },
        { href: "/about", label: "About" },
        { href: "/settings", label: "Settings" },
      ];

  return (
    <html
      lang="en"
      data-theme={theme ?? undefined}
      data-mode={mode ?? undefined}
      // The boot script may set data-mode before React loads.
      suppressHydrationWarning={theme ? true : undefined}
      className={theme ? `dark ${themeFonts}` : undefined}
    >
      {theme && !mode && (
        <head>
          <script dangerouslySetInnerHTML={{ __html: MODE_BOOT_SCRIPT }} />
        </head>
      )}
      <body className={theme ? "font-sans antialiased" : undefined}>
        <Providers session={session}>
          <main className={`${theme ? "ls-shell " : ""}min-h-screen dark:bg-gray-900 dark:text-white`}>
            <nav className={`${theme ? "ls-nav " : ""}p-4 dark:bg-gray-950`}>
              <div className="container mx-auto flex flex-wrap items-center justify-between gap-4">
                <Link href="/" className="dark:hover:drop-shadow-glow">
                  <div className="flex items-center gap-3">
                    <Image
                      src="/magicvault-logo.png"
                      alt="Logo: 8-bit image with a purple circle"
                      width={40}
                      height={40}
                    />
                    <span className={`${theme ? "ls-wordmark " : ""}text-xl sm:text-2xl`}>Magic Vault</span>
                    {theme && (
                      <>
                        <span className="look-badge look-badge-open-late ls-badge">
                          <span className="look-dot" aria-hidden="true" />
                          Open late
                        </span>
                        <span className="look-badge look-badge-phosphor ls-badge">
                          &gt; vault online<span className="ls-cursor" aria-hidden="true" />
                        </span>
                        <span className="look-badge look-badge-lamplight ls-badge">last call is whenever you want</span>
                      </>
                    )}
                  </div>
                </Link>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-semibold sm:text-base">
                  {navLinks.map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      className="dark:hover:drop-shadow-glow"
                    >
                      {link.label}
                    </Link>
                  ))}
                  {pickUser ? <SelectUserButton /> : <AuthButton />}
                  {theme && <ThemeSwitcher initial={theme} initialMode={mode} />}
                </div>
              </div>
            </nav>
            <div className="container mx-auto py-8">{children}</div>
            {env.NEXT_PUBLIC_DONATION_URL && (
              <footer className="p-4 text-sm font-semibold dark:bg-gray-950">
                <div className="container mx-auto flex justify-center">
                  <SupportLink href={env.NEXT_PUBLIC_DONATION_URL} />
                </div>
              </footer>
            )}
            {/* Signed-in only: reports come with who sent them. */}
            {session && <JudgeCall filesToGitHub={githubConfigFor(session.user.id) !== null} />}
            {/* Heads-up when a newer deploy is live (issue 133). */}
            {isFeatureEnabled("updateNotice") && <UpdateNotice buildId={currentBuildId()} />}
            <Analytics />
          </main>
        </Providers>
      </body>
    </html>
  );
}
