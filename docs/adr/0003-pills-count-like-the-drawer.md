# 0003: With copy tracking on, the owned pill counts like the drawer

Dec 31, 2026. Claude's call, under Mat's house rule to pick the best option and run with it. Mat decides with the merge.

## Why it needed deciding
Mat's Blue Power deck runs 11 Force of Will in the main deck and 1 in the sideboard, and he owns 11. The drawer gave one copy to the sideboard, filled 10 main slots and showed 1 missing. The pill under the card said "own 11 of 11", and before his last add its button offered 5 when he needed 6. The pill counted every copy he owns for each board. The drawer only counts a copy once.

The two counts come from two ideas of a sideboard. The older one, behind the pill, the header's "Own X of Y" and the deck tiles, calls the sideboard a maybe pile that needs no copies. The drawer (plan v3 on issue 206) gives the sideboard real copies, like any other board.

## What we picked
With copy tracking on, the pill, its Add amount and the "Cards I need" and "Cards I have" filters use the drawer's own count for each row. A copy already used by another board of the deck, or sitting in this deck on another board, doesn't count again.

With copy tracking off (production today), nothing changes. The pill keeps the older count.

> N.B. The deck header's "Own X of Y" and the deck tiles still use the older count. Mat's call whether they should follow the drawer too.

## How we got there
- **Teach the pill's count about sideboards.** Lost: it would only guess where the drawer puts each copy. Two different counts would drift again the next time either changes.
- **Ask the server for the drawer's count, row by row.** Won. One function counts every row of the deck the same way the drawer counts one row, so they can't disagree.
- **Change the count in production too.** Lost: production has no copies to place yet, so it can't count them. Plan v3 doesn't say what a sideboard should cost there.

## Proof
- Integration test: a copy sitting in the sideboard makes the main deck's row 1 short, and the drawer agrees.
- Browser test on the preview, desktop and phone: own 2, the main deck takes both, and the sideboard's pill says "own 0 of 1" while the drawer shows 1 missing.
