"use client";

import Image, { type ImageProps } from "next/image";
import { useState } from "react";

/**
 * A plain card back (our own drawing, not Wizards' art) that stands in while
 * a card image loads. Fills its parent, so give the parent the card's shape.
 */
export function CardBack({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute inset-0 flex items-center justify-center overflow-hidden rounded-[4.75%/3.5%] border-[6px] border-[#2b1d10] bg-gradient-to-br from-[#5a3a1e] via-[#3a2614] to-[#24170b] ${className}`}
    >
      <span className="h-[62%] w-[70%] animate-pulse rounded-[50%] bg-gradient-to-br from-[#c8a46a]/60 via-[#7a5530]/50 to-[#3d5a80]/50 shadow-[inset_0_0_18px_rgba(0,0,0,0.45)]" />
    </span>
  );
}

/**
 * A card image that shows the card back until it has loaded, then fades in.
 * The browser keeps Scryfall's images, so a card seen once shows straight away.
 */
export function CardImage({ className = "", onLoad, ...props }: ImageProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      {!loaded && <CardBack />}
      <Image
        {...props}
        className={`${className} transition-opacity duration-200 ${loaded ? "opacity-100" : "opacity-0"}`}
        onLoad={(e) => {
          setLoaded(true);
          onLoad?.(e);
        }}
      />
    </>
  );
}
