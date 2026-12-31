# 0006: Card type is one filter and one sort, on both pages

Dec 31, 2026. Claude's call, under Mat's house rule to pick the best option and run with it. Mat decides with the merge.

## Why it needed deciding
Mat, right after asking for a lands sort: "also need to filter/sort by card type. not just lands." Open questions: where the filter goes in two toolbars that are already full, what a card with two types counts as, and whether "Lands first" (0005) folds into this.

## What we picked
**Filter: one "All types" menu next to Sort, the same on both pages.** It lists only the types you have cards of. It adds up with search and the other filters, and a reload puts it back to All types.

**A card shows under every type it has.** An artifact creature is under Creatures and under Artifacts. The color filter already works that way for multicolor cards.

**Sort: "Type".** It goes in the order of the deck page's sections, then by subtype, then by name. Elves sit together, and so do Auras.

On a phone the deck's "Jump to" menu moved up beside "Group by type", so the filter doesn't add a line. On a desktop the deck's view and size buttons now share a second line, which gives the search box its room back.

**"Lands first" stays.** Type order ends with lands, like the deck page always has. Lands first is the one that puts them on top.

> N.B. There's one list of what counts as which type: `cardTypeGroups` in `src/utils/deck/cardType.ts`. A deck section uses the first type in it, the filter uses all of them.

## How we got there
- **Type chips, like the colors and rarities.** Lost: the collection page has 12 chips already, and up to eight more is a wall of them on a phone (see 0002).
- **Filter by deck section only.** Lost: picking Artifacts would hide your artifact creatures, and that reads as a bug.
- **Fold Lands first into Type.** Lost: it needs a second control for which type leads, to save one line in a menu.
- **Remember the filter like the sort.** Lost: the next deck would open with most of its cards missing.
- **Sort by type, then straight to name.** Lost: decks start grouped by type and sorted by name, so picking Type would change nothing you can see.

What we gave up: you can't pick two types at once, like instants and sorceries. On a phone, the collection page's Art and Cards buttons move down a line.

House rules behind it: run with the best option when no rule covers it, and keep changes small.

## Look at it again when
- You want two types at once. Then the menu becomes a list with check marks.
- You want a type other than lands on top.

## Mat's grade
Not graded yet.
