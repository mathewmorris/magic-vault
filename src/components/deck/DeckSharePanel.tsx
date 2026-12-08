"use client";

import { useEffect, useState } from "react";
import ShareButtons from "~/components/share/ShareButtons";
import { mutedText, panel, secondaryAction } from "~/components/home/styles";

type DeckSharePanelProps = {
  deckId: string;
  deckName: string;
  /** Whether sharing is on for this deck right now. */
  shared: boolean;
  /** True while a switch is on its way to the server. */
  pending: boolean;
  onChange: (shared: boolean) => void;
  onClose: () => void;
};

/**
 * The owner's sharing switch for a deck (issue 176). Off by default. On,
 * anyone signed in with the link can look at the deck, read only, and the
 * copy link and share buttons show up.
 */
export default function DeckSharePanel({ deckId, deckName, shared, pending, onChange, onClose }: DeckSharePanelProps) {
  // The page's own address, once the browser knows it, so the link works on
  // previews, localhost and production alike.
  const [url, setUrl] = useState("");
  useEffect(() => {
    setUrl(`${window.location.origin}/deck/${deckId}`);
  }, [deckId]);

  return (
    <section aria-label="Share this deck" className={`${panel} flex flex-col gap-4`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-bold">Show off this deck</h2>
          <p className={`text-sm ${mutedText}`}>
            {shared
              ? "Anyone signed in with the link can take a look. Look, don't touch: they can't change a thing."
              : "Just you for now. Flip the switch and your friends can peek with the link."}
          </p>
        </div>
        <button type="button" className={`${secondaryAction} px-4 py-1.5 text-sm`} onClick={onClose}>
          Done
        </button>
      </div>

      <label className="inline-flex cursor-pointer items-center gap-3 font-semibold">
        <input
          type="checkbox"
          role="switch"
          className="h-5 w-5 accent-pink-600"
          checked={shared}
          disabled={pending}
          aria-checked={shared}
          onChange={(event) => onChange(event.target.checked)}
        />
        Let friends with the link see it
      </label>

      {shared && url && (
        <ShareButtons
          url={url}
          text={`${deckName} on Magic Vault`}
          heading="Send it to your playgroup"
          hint="Paste it in Discord or the group chat. Friends need to be signed in to look."
        />
      )}
    </section>
  );
}
