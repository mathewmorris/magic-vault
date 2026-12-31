# 0005: "Lands first" is a sort, and it moves the Lands section too

Dec 31, 2026. Claude's call, under Mat's house rule to pick the best option and run with it. Mat decides with the merge.

## Why it needed deciding
Mat asked to "sort by lands when viewing deck/collection". Two things weren't spelled out: what the sort does while a deck is grouped by type, and what counts as a land.

## What we picked
**One more choice in each Sort menu: Lands first.** Lands lead, then everything else, by name inside each part.

**On a deck grouped by type, the Lands section moves to the top.** The Stacked view's Lands column and the "Jump to" list move with it.

**A land is whatever the deck page already puts under Lands** (`cardTypeGroup` in `src/utils/deck/cardType.ts`). Artifact lands count. Double-faced cards go by their front face. Land creatures like Dryad Arbor stay with the creatures.

> N.B. Both pages use `compareLandsFirst`. Change what counts as a land in `cardTypeGroup` and the sections, stats and sorts all follow.

## How we got there
- **Sort the cards and leave the sections alone.** Lost: decks start grouped by type, so picking it would look broken.
- **Turn off grouping when you pick it.** Lost: one menu quietly changing another button.
- **A "Lands only" filter.** Lost: it hides the rest, and he asked to sort. Typing "land" in the search box already gets close.
- **Count land creatures as lands.** Lost: the deck would list Dryad Arbor under Creatures and the sort would call it a land.

House rules behind it: run with the best option when no rule covers it, and keep changes small.

## Look at it again when
- Soon: Mat asked the same day to filter and sort by any card type ("not just lands"). That follows in its own PR, and Lands first may fold into it.

## Mat's grade
Not graded yet.
