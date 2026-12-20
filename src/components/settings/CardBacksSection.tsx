"use client";

import { LookBack } from "~/components/cardBacks/LookBacks";
import { mutedText } from "~/components/home/styles";
import { LOOK_BACK } from "~/utils/theme/cardBacks";
import { THEMES } from "~/utils/theme/themes";

/**
 * Settings: the card back each look uses (cardBacks flag). The one for the
 * look that's on gets a ring (globals.css), so this page needs no state.
 */
export default function CardBacksSection() {
  return (
    <section aria-labelledby="card-backs-heading" className="space-y-4" data-card-backs>
      <div className="space-y-1">
        <h2 id="card-backs-heading" className="text-2xl font-bold">
          Card backs
        </h2>
        <p className={`text-sm ${mutedText}`}>
          Each look has its own card back. It shows while a card&apos;s picture loads. Switch looks in the top bar.
        </p>
      </div>
      <ul className="grid grid-cols-3 gap-4 sm:gap-6">
        {THEMES.map((theme) => (
          <li key={theme.id} className="space-y-2 text-center" data-card-back-option={theme.id}>
            <div className={`card-back-pick card-back-pick-${theme.id} relative mx-auto aspect-[63/88] w-full max-w-[10rem] rounded-[4.75%/3.5%]`}>
              <LookBack look={theme.id} />
            </div>
            <div className="text-sm font-semibold">{theme.name}</div>
            <div className={`text-xs ${mutedText}`}>
              {LOOK_BACK[theme.id] === "magic" ? "Real Magic back" : "Magic Vault sleeve"}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
