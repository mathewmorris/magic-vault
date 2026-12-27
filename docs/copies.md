# Real copies (issue 206)

Magic Vault is moving from counts to real copies. Today a collection says "3 Lightning Bolt" and decks only compare against that number. With real copies, each card you own is its own row (`CardCopy`), and a deck pulls copies out of your collection. One copy sits in one deck at a time, and every copy keeps a history (`CopyEvent`).

The plan and Mat's answers live on issue 206. This page covers what's built so far (steps 1, 2, 2b and 3).

## Step 1: copies, where they sit, history

Behind the `copyTracking` flag (`NEXT_PUBLIC_FEATURE_COPY_TRACKING`): on in previews, off in production. No screens change.

- **Counts stay the source of truth for now.** `CardsOnCollections` still holds how many of each printing and finish you have. `copies.sync` makes one `CardCopy` per copy those counts describe, and retires extras when a count goes down.
- **One sync at a time.** Each sync takes a lock for that user (a Postgres advisory lock) and does its reads and writes in one transaction, so two syncs at once can't make double copies. The second waits for the first, then finds nothing left to do.
- **Copies are never deleted.** A copy that leaves gets `leftAt` set and a "removed" event, so its history stays. Free copies leave first, newest first, so a deck keeps its cards as long as it can. A copy leaving a deck gets a "freed" event first, with the deck's name.
- **Deleted collections are left alone.** Their copies stay as they were, so recovering the collection brings them back.
- **Proposed placements, not applied.** `copies.proposal` works out where your free copies would go in your existing decks. Nothing moves until you review it (a later step). The order:
  - Built decks first, then the deck you changed most recently.
  - Commander, then main, then side.
  - Each slot takes the same printing and finish, then the same printing in another finish, then any other printing of the card, unless the deck row asks for its exact printing (`CardsOnDecks.exactPrinting`).
  - Proxies fill their slots without a copy. A copy is never taken from another deck.
- `copies.summary` shows how many copies you have, how many sit in a deck, and whether they match your counts. `copies.history` shows one copy's events, oldest first.

## Step 2: the pill opens a Manage drawer

Same flag. On your own deck, tapping the owned pill ("own 1 of 2", "need 1") opens a **Manage** drawer instead of adding the missing copies straight away. Step 3 adds buttons to it. It shows:

- **This deck:** one line per copy the deck card asks for: *here* (a copy sitting in this deck), *proxy*, *would go here* (the free copy the placement review would put here), *in [deck]* or *would go to [deck]* (your copy belongs to another deck), or *missing*.
- **Your other copies** of the card, any printing, and where each one is.
- **History:** the latest moves of those copies.
- **Add missing:** today's one-tap add of the copies you're short of moved into the drawer, until the smart adds replace it (step 4).

Nothing is placed in a deck yet, so most slots read *would go here* until the review step. The pill's own text stays as it is today for the same reason. The drawer is a side panel on wide screens and a bottom sheet on phones, and floats over the list so nothing underneath moves. Opening it also brings your copies in step with your collection.

## Step 2b: review and put copies in

Same flag. **Your decks → Put cards in decks** opens a review of where your free copies would go, deck by deck, in the order they get them: Built decks first, then the deck you changed most recently.

N.B. The review shows pictures, not sentences: each deck has its art, a "collection → deck" line with icons, the card images going in (×2 for more than one, a small arrows badge when it's another version than the deck lists), and icon chips for what's already in, proxies and still missing.

- **Put it in / Put all N in** on a deck does that deck; **Put all N cards in** at the top does every deck on the list. The server works the placements out again when you tap, under the same per-user lock as sync, so a copy is never placed twice.
- Each copy put in gets a "placed" event. All the events of one tap share an action id (`CopyEvent.actionId`), and **Undo** frees exactly those copies again (each gets a "freed" event). A copy that moved since stays where it is.
- After that, the drawer shows the copy as *In deck* instead of *Ready to put in*.

The drawer shows the card's picture and a strip of small cards, one per copy the deck asks for, coloured and iconed by what fills it (in deck, ready to put in, proxy, other deck, missing). Lines that read the same fold into one ("2× Not owned"). Empty sections are left out.

## Step 3: adds and removes move your copies

Same flag. A deck and your copies now change together, in one server call under the same per-user lock (`src/server/copies/deckMoves.ts`).

- **Adding a card** (the add panel, `+`, combos, an import, a scanner deck run) pulls in a free copy: the same printing and finish first, then another finish, then other art. A row marked exact printing only takes that printing. The toast says which copy went in.
- **It never takes a copy from another deck.** The toast names the deck that has it, and the drawer offers **Move here**. If you have none, the card goes in as missing. Your collection never changes.
- **Taking a card out** gives the copy back to your collection as free. When only some of a card's copies come out, the ones that don't match the deck's printing go first. Lowering a count, replacing the deck with an import and adding proxies do the same. Moving a card to another board takes its copies along.
- **Deleting a deck** frees its copies. Recovering it brings the card list back, not the copies: **Put cards in decks** fills it again.
- **In the drawer:** **Use it** on a free copy and **Move here** on one in another deck, while the card has an open slot. The screen changes on the tap.
- **Undo** on every one of these. It takes back that tap only: the count, and exactly the copy that moved. A copy that moved again since stays where it is. A copy sent back to a deck that has filled the slot meanwhile comes back free.

`copies.useCopy` and `copies.undoMove` are the drawer's calls. `deck.undoStep` undoes a `+` or `-`. Events of one tap share an action id, so a move writes "freed" and "placed" as a pair.

The pill's text still counts the way it did before copies (step 4 or later changes that).

## The magic drawer (issue 207)

Behind its own flag, `magicDrawer` (`NEXT_PUBLIC_FEATURE_MAGIC_DRAWER`), on top of `copyTracking`. The Manage drawer slides open, from the side or up from the bottom on a phone, where you can also swipe it down to close. Every version of the card you own fans out like a hand of cards, one per printing and finish, with a count on the piles.

- Tap a version to see its price, for that exact printing and finish, and where its copies are.
- **Put in this deck** uses a free copy. **Move here from [deck]** takes one from another deck. When every slot is filled, **Swap in for [version]** sends that copy back to your collection. All three have Undo.
- The fan takes the place of the "Your other copies" list.
- With "reduce motion" on, nothing slides.

`src/utils/copies/piles.ts` makes the piles and decides what a tap does.

## Data

- `CardCopy`: user, collection, printing (`cardId`), finish, condition, language, the deck and board it sits in (if any), and `leftAt`.
- `CopyEvent`: kind (`added`, `removed`, `placed`, `freed`), the deck and its name at the time, the board, the action it belongs to, and when.
- `User.defaultCollectionId`: where new copies will go (the "Add to collection" button, a later step). Empty for now.
- `CardsOnDecks.exactPrinting`: a deck card that wants its exact printing, not any version. Off by default.

The migration only adds tables and columns. It doesn't fill anything in: copies are made by `copies.sync` behind the flag.
