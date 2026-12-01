import { type Metadata } from "next";
import { IBM_Plex_Mono, Pixelify_Sans } from "next/font/google";
import Link from "next/link";
import Image from "next/image";
import { Analytics } from "@vercel/analytics/react";

import AuthButton from "~/components/AuthButton";
import JudgeCall from "~/components/judgeCall/JudgeCall";
import { githubConfigFor } from "~/server/judgeCall/config";
import SupportLink from "~/components/SupportLink";
import { env } from "~/env";
import { getServerAuthSession } from "~/server/auth";
import { siteUrl } from "~/server/linkPreview/siteUrl";
import "~/styles/globals.css";
import { Providers } from "./providers";

// Pixel Terminal look (VA-11 Hall-A inspired option, see the look PR).
const bodyFont = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-body", display: "swap" });
const displayFont = Pixelify_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-display", display: "swap" });

const SITE_DESCRIPTION =
  "A web app for managing and playtesting your Magic the Gathering card collection.";

export const metadata: Metadata = {
  // Makes link preview URLs (og:image, og:url) absolute, which chat apps need.
  metadataBase: siteUrl(),
  title: "Magic Vault",
  description: SITE_DESCRIPTION,
  icons: { icon: "/favicon.ico" },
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
    <html lang="en" className={`dark ${bodyFont.variable} ${displayFont.variable}`}>
      <body className="font-sans antialiased">
        <Providers session={session}>
          <main className="look-shell min-h-screen dark:bg-gray-900 dark:text-white">
            <nav className="look-nav p-4 dark:bg-gray-950">
              <div className="container mx-auto flex flex-wrap items-center justify-between gap-4">
                <Link href="/" className="dark:hover:drop-shadow-glow">
                  <div className="flex items-center gap-3">
                    <Image
                      src="/magicvault-logo.png"
                      alt="Logo: 8-bit image with a purple circle"
                      width={40}
                      height={40}
                    />
                    <span className="look-wordmark font-display text-xl sm:text-2xl">Magic Vault</span>
                    <span className="look-badge hidden font-display text-sm md:inline">&gt; vault online<span className="look-cursor" aria-hidden="true">_</span></span>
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
                  <AuthButton />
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
            <Analytics />
          </main>
        </Providers>
      </body>
    </html>
  );
}
