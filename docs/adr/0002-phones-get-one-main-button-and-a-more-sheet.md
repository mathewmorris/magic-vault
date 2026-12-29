# 0002: Phones get one main button and a More sheet

Dec 27, 2026. Claude's call, under Mat's house rule to pick the best option and run with it. Mat decides with the merge.

## Why it needed deciding
Mat tried a deck on his iPhone: "so many buttons. So cramped." Six buttons of the same size wrapped over three lines above the cards. On a card page: "I wish it were easier to read with whitespace on mobile."

## What we picked
**Deck page.** Phones show **Add cards**, big and pink, and **More**. More opens a bottom sheet with an icon and a word per row: Import, Share, Add to collection, the three exports, and Delete in red at the bottom. From 640 px up the header is what it was.

**Card page.** Below 768 px it has one side margin instead of two (32 px more room for text), more space between sections than inside them, and one fact per line in Your copies.

> N.B. A new button in the wide header also has to go in the sheet (`sheetGroups` in `src/app/deck/[id]/page.tsx`). `e2e/deck-copies.spec.ts` fails if a phone can't reach it.

> N.B. The sheet has no drag handle on purpose. It's exactly as tall as its list, and a handle that doesn't drag feels broken.

## How we got there
- **Same buttons, smaller.** Lost: still six things competing, and harder to hit with a thumb.
- **One row that scrolls sideways.** Lost: it hides buttons with no sign they're there.
- **Icons with no words.** Lost: "add to collection" and "import" have no icon everyone knows.
- **A bar stuck to the bottom of the screen.** Lost: the add panel, the card drawer and Judge Call already live there.
- **One main button and More.** Won. Apple says to keep only the most important actions on an iPhone's bar and put the rest in a More menu, with one main action. Nielsen Norman Group says the same: hide what people use now and then, never what they use all the time.

Add cards is the main one because you do it over and over. You import a list about once per deck, and an empty deck still has its own Import button in the middle of the page.

## Proof
- [Apple, Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars) and [Pull-down buttons](https://developer.apple.com/design/human-interface-guidelines/pull-down-buttons)
- [Nielsen Norman Group, contextual menus](https://www.nngroup.com/articles/contextual-menus-guidelines/)
- Before and after pictures: PR 216.

What we gave up: Import, Share and Export take two taps on a phone instead of one.

House rules behind it: run with the best option when no rule covers it, follow the three Late Shift looks, and catch problems before a preview reaches Mat.

## Look at it again when
- You keep opening More for the same thing. That one should come out next to Add cards.
- The sheet gets past about ten rows.
- The collection page gets the same complaint. It has the same kind of header and can use the same sheet.

## Mat's grade
Not graded yet.
