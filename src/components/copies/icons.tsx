import { type ReactNode } from "react";

/**
 * Small line icons for copies (issue 206): where a copy sits, where it's
 * going, and what's still missing. Drawn inline, in the text colour, so they
 * follow each theme.
 */

type IconProps = { className?: string; title?: string };

function Svg({ className = "h-4 w-4", title, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      {children}
    </svg>
  );
}

/** A box of cards: a collection. */
export function CollectionIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3 8h18v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />
      <path d="M5 8V5a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3" />
      <path d="M10 12h4" />
    </Svg>
  );
}

/** A fanned stack of cards: a deck. */
export function DeckIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="7" y="3" width="12" height="16" rx="1.5" />
      <path d="M4 7v12a2 2 0 0 0 2 2h9" />
    </Svg>
  );
}

export function ArrowIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 12h15" />
      <path d="m13 6 6 6-6 6" />
    </Svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m5 12 5 5 9-10" />
    </Svg>
  );
}

/** A dashed card: a proxy stands in for one you own. */
export function ProxyIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="5" y="3" width="14" height="18" rx="2" strokeDasharray="3 3" />
      <path d="M9 12h6" />
    </Svg>
  );
}

/** An empty card with a question mark: you don't own this one yet. */
export function MissingIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M10 9.5a2 2 0 1 1 2.5 1.9c-.4.2-.5.5-.5 1V13" />
      <path d="M12 16.5h.01" />
    </Svg>
  );
}

/** Two arrows: another printing or finish than the deck lists. */
export function OtherVersionIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 8h13l-3-3" />
      <path d="M20 16H7l3 3" />
    </Svg>
  );
}

export function UndoIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
    </Svg>
  );
}
