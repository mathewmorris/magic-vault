"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { CardImage } from "./CardBack";

/** Scryfall's normal size, 488 x 680, shown at half. */
const FACE_WIDTH = 244;
const FACE_HEIGHT = 340;
const GAP = 8;
const EDGE = 8;

type Spot = { left: number; top: number };

/**
 * Where the pop-out goes: right of the name, or left of it when there's no
 * room, and always inside the window.
 */
export function peekSpot(anchor: DOMRect, faces: number, viewport: { width: number; height: number }): Spot {
  const width = faces * FACE_WIDTH + (faces - 1) * GAP;
  let left = anchor.right + 12;
  if (left + width > viewport.width - EDGE) left = anchor.left - width - 12;
  if (left < EDGE) left = Math.max(EDGE, viewport.width - width - EDGE);
  const middle = anchor.top + anchor.height / 2 - FACE_HEIGHT / 2;
  const top = Math.min(Math.max(EDGE, middle), Math.max(EDGE, viewport.height - FACE_HEIGHT - EDGE));
  return { left, top };
}

/** Pop-out next to a name, full-screen sheet on a phone, or the List view's preview column. */
export function Faces({ name, images, size }: { name: string; images: string[]; size: "peek" | "sheet" | "pane" }) {
  const two = images.length > 1;
  return (
    <div className="flex items-start justify-center gap-2">
      {images.map((src, index) => (
        // The card's shape holds its place, with a card back, until the image loads.
        <span
          key={src}
          className={`relative block aspect-[488/680] rounded-[4.75%/3.5%] shadow-xl ${
            size === "sheet"
              ? two
                ? "w-[min(244px,42vw)]"
                : "w-[min(320px,80vw)]"
              : size === "pane" && two
                ? "w-[166px]"
                : "w-[244px]"
          }`}
        >
          <CardImage
            src={src}
            alt={two ? `${name} (${index === 0 ? "front" : "back"})` : name}
            width={FACE_WIDTH}
            height={FACE_HEIGHT}
            className="relative h-full w-full rounded-[4.75%/3.5%]"
            // Straight from Scryfall's CDN, like the rest of the deck page.
            unoptimized
          />
        </span>
      ))}
    </div>
  );
}

/** The card a list row is showing, for a page that shows it in its own spot. */
export type PeekedCard = { name: string; images: string[] };

/** The wide-screen breakpoint where a page's own preview spot is on screen. */
const PANE_QUERY = "(min-width: 1024px)";

type CardPeekProps = {
  href: string;
  name: string;
  /** The whole card, front first. With none, this is just the link. */
  images: string[];
  className?: string;
  /**
   * On a wide screen, hand the card to the page's preview spot instead of
   * popping it out next to the name. Phones still get the full-screen sheet.
   */
  onPeek?: (card: PeekedCard | null) => void;
  children: ReactNode;
};

/**
 * A card name that shows the whole card: on hover or keyboard focus it pops
 * out next to the name, and on a phone the first tap opens it full screen
 * (with a way on to the card page) instead of leaving the deck.
 */
export default function CardPeek({ href, name, images, className, onPeek, children }: CardPeekProps) {
  const anchor = useRef<HTMLAnchorElement>(null);
  const pointer = useRef<string>("mouse");
  const [spot, setSpot] = useState<Spot | null>(null);
  const [sheet, setSheet] = useState(false);
  const peekId = useId();

  const canPeek = images.length > 0;

  const paneWide = () => typeof window.matchMedia === "function" && window.matchMedia(PANE_QUERY).matches;

  function show() {
    if (onPeek && paneWide()) {
      onPeek({ name, images });
      return;
    }
    const box = anchor.current?.getBoundingClientRect();
    if (!box) return;
    setSpot(peekSpot(box, images.length, { width: window.innerWidth, height: window.innerHeight }));
  }
  const hide = () => {
    setSpot(null);
    onPeek?.(null);
  };

  // A hover pop-out doesn't follow the page, so scrolling puts it away.
  useEffect(() => {
    if (!spot) return;
    const off = () => setSpot(null);
    window.addEventListener("scroll", off, { passive: true, capture: true });
    return () => window.removeEventListener("scroll", off, { capture: true });
  }, [spot]);

  useEffect(() => {
    if (!sheet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSheet(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet]);

  if (!canPeek) {
    return (
      <Link href={href} className={className}>
        {children}
      </Link>
    );
  }

  return (
    <>
      <Link
        ref={anchor}
        href={href}
        className={className}
        aria-describedby={spot ? peekId : undefined}
        onPointerDown={(e) => {
          pointer.current = e.pointerType;
        }}
        onPointerEnter={(e) => {
          pointer.current = e.pointerType;
          if (e.pointerType !== "touch") show();
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== "touch") hide();
        }}
        onKeyDown={(e) => {
          pointer.current = "keyboard";
          if (e.key === "Escape") hide();
        }}
        onFocus={() => {
          if (pointer.current === "keyboard") show();
        }}
        onBlur={hide}
        onClick={(e) => {
          // On a phone the first tap shows the card; the sheet links on.
          if (pointer.current === "touch") {
            e.preventDefault();
            hide();
            setSheet(true);
          }
        }}
      >
        {children}
      </Link>
      {spot &&
        createPortal(
          <div
            id={peekId}
            role="tooltip"
            aria-label={`${name} card`}
            className="pointer-events-none fixed z-50"
            style={{ left: spot.left, top: spot.top }}
          >
            <Faces name={name} images={images} size="peek" />
          </div>,
          document.body,
        )}
      {sheet &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={name}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-gray-950/80 p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSheet(false);
            }}
          >
            <Faces name={name} images={images} size="sheet" />
            <div className="flex items-center gap-3">
              <Link
                href={href}
                className="rounded-full bg-pink-600 px-4 py-2 text-sm font-semibold text-white hover:bg-pink-700"
              >
                Open card page
              </Link>
              <button
                type="button"
                autoFocus
                className="rounded-full border border-white/60 px-4 py-2 text-sm font-semibold text-white"
                onClick={() => setSheet(false)}
              >
                Close
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
