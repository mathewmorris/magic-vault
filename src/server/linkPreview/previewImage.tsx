/* eslint-disable @next/next/no-img-element -- ImageResponse renders plain <img>, not next/image. */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

/**
 * Link preview images (og:image / twitter:image), 1200 x 630.
 *
 * Chat apps and social sites crop previews to roughly 1.91:1, so a raw card
 * image (portrait, 5:7) loses its name and type line. Instead the card sits
 * whole on the left of a wide branded image, with its name, type and set on
 * the right.
 */
export const PREVIEW_SIZE = { width: 1200, height: 630 };
export const PREVIEW_CONTENT_TYPE = "image/png";

// Crawlers fetch the same image again and again. Cards almost never change,
// so let the CDN keep it for a week.
const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
};

const BACKGROUND = "linear-gradient(135deg, #111827 0%, #1f1033 55%, #4b0540 100%)";
const IMAGE_TIMEOUT_MS = 5000;
// Scryfall answers 400 to requests without a real User-Agent and Accept.
const IMAGE_HEADERS = {
  "User-Agent": "MagicVault/1.0 (link previews)",
  Accept: "image/jpeg,image/png;q=0.9,*/*;q=0.5",
};

// Card images are 672 x 936 (5:7). This fills the height with a small margin.
const CARD_HEIGHT = 570;
const CARD_WIDTH = Math.round((CARD_HEIGHT * 672) / 936);

export type PreviewCard = {
  name: string;
  typeLine: string | null;
  setName: string | null;
  imageUrl: string | null;
};

async function logoDataUrl(): Promise<string | null> {
  try {
    const png = await readFile(path.join(process.cwd(), "public/magicvault-logo.png"));
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    return null;
  }
}

/**
 * Fetches the card image up front, so a slow or missing Scryfall image
 * gives a preview without the card instead of an error.
 */
async function imageDataUrl(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const response = await fetch(url, {
      headers: IMAGE_HEADERS,
      signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
    });
    if (!response.ok) {
      console.warn(`link preview: card image ${response.status} for ${url}`);
      return null;
    }
    const type = response.headers.get("content-type") ?? "image/jpeg";
    if (!type.startsWith("image/jpeg") && !type.startsWith("image/png")) {
      console.warn(`link preview: card image is ${type}, not jpeg or png, for ${url}`);
      return null;
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    return `data:${type.split(";")[0]};base64,${bytes.toString("base64")}`;
  } catch (error) {
    console.warn(`link preview: card image fetch failed for ${url}`, error);
    return null;
  }
}

/** Long names get a smaller font so they fit on two lines. */
export function nameFontSize(name: string): number {
  if (name.length > 36) return 44;
  if (name.length > 20) return 52;
  return 64;
}

function Brand({ logo, size }: { logo: string | null; size: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: size / 3 }}>
      {logo && <img src={logo} width={size} height={size} alt="" />}
      <div style={{ fontSize: size * 0.6, color: "#fca9cd" }}>Magic Vault</div>
    </div>
  );
}

export async function cardPreviewImage(card: PreviewCard): Promise<ImageResponse> {
  const [logo, image] = await Promise.all([logoDataUrl(), imageDataUrl(card.imageUrl)]);
  const details = [card.typeLine, card.setName].filter((line): line is string => !!line);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          // Wide side margins, so apps that crop the sides a little keep
          // the whole card.
          padding: "30px 80px",
          background: BACKGROUND,
          color: "white",
        }}
      >
        {image && (
          <img
            src={image}
            width={CARD_WIDTH}
            height={CARD_HEIGHT}
            alt=""
            style={{ borderRadius: 22, boxShadow: "0 0 40px rgba(250, 10, 169, 0.45)" }}
          />
        )}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            flex: 1,
            height: "100%",
            paddingLeft: image ? 52 : 0,
            paddingTop: 40,
            paddingBottom: 20,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ fontSize: nameFontSize(card.name), lineHeight: 1.1 }}>{card.name}</div>
            {details.map((line) => (
              <div key={line} style={{ fontSize: 32, color: "#d1d5db" }}>
                {line}
              </div>
            ))}
          </div>
          <Brand logo={logo} size={64} />
        </div>
      </div>
    ),
    { ...PREVIEW_SIZE, headers: CACHE_HEADERS },
  );
}

/** The site-wide preview: logo, name and tagline. */
export async function sitePreviewImage(): Promise<ImageResponse> {
  const logo = await logoDataUrl();
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 30,
          background: BACKGROUND,
          color: "white",
        }}
      >
        {logo && <img src={logo} width={260} height={260} alt="" />}
        <div style={{ fontSize: 84 }}>Magic Vault</div>
        <div style={{ fontSize: 34, color: "#d1d5db" }}>
          Track, search and build with your Magic: The Gathering collection
        </div>
      </div>
    ),
    { ...PREVIEW_SIZE, headers: CACHE_HEADERS },
  );
}
