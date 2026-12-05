import { type MetadataRoute } from "next";

// Web app manifest, served at /manifest.webmanifest. Gives phones the Magic
// Vault name and icon when the site is added to a Home Screen. The icons are
// drawn by scripts/app-icons/generate.py in the Open Late look.
//
// display "browser" keeps today's behavior: the Home Screen icon opens the
// site in the browser. Opening it full screen like an app ("standalone") is a
// separate call, since on iPhone that app keeps its own sign-in, apart from
// Safari's, so an emailed sign-in link would land in Safari instead.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Magic Vault",
    short_name: "Magic Vault",
    description: "Manage and playtest your Magic: The Gathering collection.",
    start_url: "/",
    scope: "/",
    display: "browser",
    background_color: "#0b0820",
    theme_color: "#0b0820",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
