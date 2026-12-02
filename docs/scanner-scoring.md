# How the scanner decides which card it's looking at

This is the plain version. The knobs live in
[`src/utils/recognition/scoringConfig.ts`](../src/utils/recognition/scoringConfig.ts),
and the code that uses them is `src/utils/recognition/fuse.ts`.

## The short version

1. The camera finds the card's outline and waits for the picture to get sharp.
2. It reads everything it can off the card. Each thing it reads is a **cue**.
3. Every card it could be is a **candidate**. Each candidate gets a **score**.
4. Each cue pushes a candidate's score up (it fits) or down (it doesn't).
5. The best score wins, but the scanner only adds the card on its own when it's
   **confident**. Otherwise it shows a short list and you tap the right one.

That's not machine learning yet. It's a hand-built scorecard: we picked the
points each cue is worth. The "Teaching it" section at the bottom is how we'd
let real scans pick the points instead.

## Finding the card

The corner model guesses the card's four corners and says how sure it is.
OpenCV's edge search is the backup. An outline only counts as a card when it
is card-shaped: every corner between 65 and 115 degrees
(`CARD_MIN_CORNER_ANGLE`), each side at least 70% of the side across from it
(`CARD_MIN_SIDE_BALANCE`), the right proportions and big enough. The scanner
only locks on an outline scored at least `DETECT_MIN_SCORE` (0.5). All three
are in the tuner under "Finding the card".

When the corner model is unsure (under 0.7), OpenCV looks too and the larger
outline wins if it surrounds the other: the card is the outermost rectangle.
A black-bordered card on a dark mat has almost no outer edge, so edge search
stops at the coloured frame inside the border. When the band just outside the
outline is flat, darker than inside and much smoother than what lies past it,
the outline is grown by the border's width (`outerBorder.ts`), so the bottom
line printed on the border isn't cut off.

Every outline then goes through three more checks:

- **Square corners** (`squareCard.ts`): every Magic card is the same 63 x 88
  mm rectangle. A skewed outline (one corner guessed inside the name bar) is
  replaced by the best card-shaped rectangle around it, snapped to the card's
  edges, unless the skewed one fits the edges clearly better
  (`SQUARE_CARD_PREFERENCE`, 0.9: the rectangle needs 90% of its edge score).
  The debug label shows a shape score next to the detector's own: 1.00 for
  square corners and a card's proportions.
- **Sleeves** (`sleeve.ts`): a coloured sleeve shows as a colourful band just
  inside the outline that stops at the card's own black or white border. When
  3 or 4 sides show it, the outline moves in to the card's edge. With the
  `plainSleeves` flag (on in previews and the homelab, off in production for
  now), clear and black sleeves count too. A clear sleeve's band looks like
  the table just outside it, then steps to the card's border; a black
  sleeve's band is flat and dark, then steps up to a lighter card edge. Both
  are snug (1 to 2 mm, under 3% of the card), so only a step that close in
  counts, and 3 sides must agree on the sleeve's width to within 1.2 mm; a
  card's own black border runs 3.5% or more and isn't mistaken for one.
  Blown-out glare is left out of every look and each look takes the middle
  value, so a shine streak across the sleeve doesn't move the edge. A
  black-bordered card in a black sleeve, or in a clear sleeve on a dark
  table, shows no edge and is left alone: its outline is a couple of percent
  big, which costs little.
- **Is there a card here** (`cardContent.ts`): a card face is busy; a blank
  sheet of paper or a table isn't. The inside of the outline needs at least
  `CARD_MIN_DETAIL` (8) of detail, or it isn't a card and nothing is snapped.
  Mat's blank paper measured about 2, card faces 22 to 28. Snap mode checks
  the snapped picture itself too, so a blank sheet is never queued; the
  camera says "No card in that one" instead.
- **Which way up** (`upright.ts`): the text box is a pale panel in the lower
  third, the art the upper half. When the lower band is mostly bright
  (70%+ against the card's own range) and the upper one isn't, it's upright;
  the other way round, it's upside down and is turned before reading, and its
  thumbnail is shown right side up. Full-art cards, flip, split, aftermath
  and saga cards don't fit that pattern, so it says it can't tell and the
  reader tries both ways round as before. They're never turned on this alone.

Tokens print their parent set's code ("NEO") but are filed under a token set
("tneo"), so the set and number lookup searches both.

## Getting a sharp picture

Phones refocus the moment the picture holds still, which is exactly when a
scan starts. So the scanner doesn't grab the first frames. It takes a frame
every `burstGapMs` (100 ms), scores how sharp the card's part of each frame is
(how much the edges jump from pixel to pixel), and stops once three frames in
a row are within 10% of the sharpest it has seen. It reads the three sharpest.
If the camera never settles it gives up after 16 frames and uses the best it
got. On Android Chrome it also asks the camera to focus continuously and to
focus on the card's middle. iPhones don't let a web page do that.

Those numbers are `DEFAULT_FOCUS` in `src/utils/recognition/focus.ts`.

### Never trusting blurry text

Art can be sharp while the name and bottom line are soft, so frame sharpness
alone isn't enough. Once the card is found, each sampled frame is also scored
on just its two text lines: the strip with the name (3% to 11% down the card)
and the strip with the set, number and copyright (89% to 97% down), each 90%
of the card's width. The score is the softer of the two (`textSharpness` in
`focus.ts`). A crisp card scores about 1500; around 450 the collector number
already stops reading.

Under `TEXT_SHARPNESS_MIN` (400, in the tuner under "Sharp enough to read")
the scanner won't add anything, however sure the match looks. It says the text
is too blurry, asks the camera to refocus, and looks again, up to
`MAX_SOFT_LOOKS` (4) times. Those looks don't use up the normal three tries.
If it's still blurry after that, it shows the pick list instead of guessing.

Refocusing (`refocus` in `src/utils/scan/cameraFocus.ts`) uses whatever the
camera offers: a one-shot focus on the card, then back to continuous;
setting the focus point on the card again; or, on a desktop webcam that only
has manual and continuous (a Logitech in Chrome), manual for a moment and back
to continuous, which starts a fresh autofocus hunt. iPhone Safari offers none
of these to a web page. There, moving the card a little closer or further away is what makes
it refocus, and the notice says so. It never touches the zoom: that moves the
whole picture out from under the card's outline, and on an iPhone the preview
visibly jumps and tears while the camera reconfigures.

### Calibrating focus once (a camera that doesn't move)

Autofocus is built for a camera that moves. A webcam on a stand, always the
same distance from the mat, gains nothing from it and loses a lot: it hunts
every time a card goes down. So the first time a camera that a page can focus
by hand shows up, the scanner opens a Focus panel before it scans
(`FocusCalibration.tsx`). Nothing is scanned while it's open.

- **The meter** reads the card's text sharpness on the same scale as
  `TEXT_SHARPNESS_MIN` (the pink line is what a scan needs), or the middle of
  the picture when there's no card in view. It's smoothed and shows its best.
- **Find best focus** sweeps the lens: 11 stops across its whole range, then 7
  more between the best stop's neighbours, three looks at each, and takes the
  top of a parabola through the best three (`focusCalibration.ts`). Then it
  holds the lens there.
- **Lens position** is a slider to set it by hand, with Save.
- **Back to autofocus** forgets it.

The best lens position is saved in the browser, per camera, under
`magic-vault:scan:focus:<camera name>` (the name, since a browser can hand out a new device id on another visit). Next time it's set before the first scan,
without the panel. While focus is held the scanner never asks the camera to
refocus; a blurry read tells you to put the card where you calibrated or
calibrate again.

`/focus-target` is a card-sized target to calibrate on: a black border so it's
found like a card, fine print where a card's name and bottom line are, and a
QR-like block of 2 mm squares. Print it at 100% or show it on a phone.

Cameras that only offer manual and continuous with no lens range get "Hold
focus here". iPhone Safari offers none of this to a page; the panel says so
and shows only the meter.

### A different card in the same spot

After a scan the tracker waits for the card to leave before it scans again.
Slide one card off and the next one on fast, in the same place, and it never
saw the first one leave. So at each capture it keeps a 6x8 grey thumbnail of
the card (`cardSignature.ts`), evened out so a change of light barely moves
it, and compares the card in view with it on every tick. It's coarse on
purpose: a card held in a hand wobbles a few pixels, which on a finer grid
looked like a new card and rescanned the card in hand over and over. A new
card takes `SWAP_LOOKS` (3) looks in a row past `SWAP_SIGNATURE_DISTANCE`
(0.45); looks that clearly match become the new reference, so slow changes in
light or tilt don't add up. That's what lets a second printing of the same
name, put down where the first one was, get its own scan.

The name and the set and number are read off the same flat card the picture
model sees. The copyright line on an older card is only a few pixels tall
there, so it's read from a second, bigger copy taken from the full 1080p
frame, as big as the camera really has pixels for, up to twice the size
(`TEXT_SCALE` and `textScaleFor` in `model.ts`). Blowing up a card that's
small in the frame only blurs it, so then it just uses the flat card. When
the name read is unsure (Tesseract under 70% sure), or the bottom line reads
as nothing, it tries again in pure black and white, which drops textured or
coloured frames behind the letters. A year read with a gap in it right before
"Wizards" ("201 1 Wizards") still counts as 2011.

## The cues

Each cue gives every candidate two numbers:

- **agreement**, from -1 (says it's definitely not this card) to 1 (says it is);
- **quality**, from 0 to 1, for how well the cue was read.

A cue that couldn't be read says nothing at all. It never counts against a card.

| Cue | Where it comes from | What it's good for |
| --- | --- | --- |
| image | What the card looks like compared with indexed card pictures | Which card, and often which art |
| name | The title bar, read as text | Which card |
| collector | Set code and number at the bottom left (2015 and later), or just "140/249" on older cards | Which printing |
| year | The last year in the copyright line on older cards ("1993-2011" means 2011) | Which printing, before 2015 |
| symbol | The set symbol's shape, compared with each candidate set's symbol | Which set, from Tempest (1997 frame) on |
| type | The type line, against today's wording ("Creature — Goblin" on a card that's "Goblin Warrior" now) | Before or after the 2007 type update; "Summon" means before 1999 |
| frame | Old (to 2003), 2003 or 2015 frame, read from the set code or copyright year | Which era of printing |
| rarity, border, foil | Set symbol colour, border colour, the star or dot by the number | Telling reprints apart, a little |

Printings that only exist on Magic Online or Arena (Magic Online promos,
Vintage Masters, the Masters Editions, Alchemy and so on) are dropped before
anything is scored: a camera is always pointed at paper.

### Comparing art with no pictures indexed

When the server has no card pictures indexed, the scanner fetches the top ten
candidates' own pictures (through `/api/card-image/<id>`, a cached copy of
Scryfall's) and runs them through the same model as the camera's card, in the
browser. How alike they are then counts as the image cue, just as an indexed
match would. Each picture is fetched and embedded once per page.

It only does this when what it read isn't enough on its own. A read that's
already sure (a set code and number, say) stays as it is: reprints share art,
so comparing pictures there turns a sure pick into a tie.

### A name read with noise after it

The title OCR often picks up a word or two past the name, like
"Goblin Riledriver hi OF" off a soft webcam frame. The read cut to the
candidate name's number of words counts too, at `NAME_EXTRA_WORDS` (0.95) of
a clean read, so a one-letter slip plus noise still counts as the name.

## The score

```
score = how alike the pictures are (0 to 1)
      + up to NAME_WEIGHT for the name
      + EXACT_PRINTING_BONUS if set and number are this printing
        (or SET_BONUS for the set alone, or NUMBER_ONLY_BONUS for the number alone)
      + YEAR_BONUS if the copyright year fits (minus YEAR_PENALTY if it doesn't)
      + OLD_PRINTING_BONUS if the number, the year and the name all fit an older card
      + TYPE_BONUS if the type line wording fits when it was printed (minus TYPE_PENALTY if not)
      + FRAME_BONUS if the frame era fits (minus FRAME_PENALTY if not)
      + SYMBOL_BONUS if the set symbol fits this set (minus SYMBOL_PENALTY if another fits better)
      + small bonuses or penalties for rarity, border, foil
```

With no card pictures indexed, the picture part is replaced by a starting
score: `PRINTING_ONLY_SIMILARITY` for a printing found by set and number,
`NAMED_ONLY_SIMILARITY` for one found by name alone.

The name only starts adding points above `NAME_FLOOR` (60% alike), so a
half-right read can't drag a wrong card up. A bad name read never subtracts,
because text reading misses far more often than the pictures do.

## When it adds on its own

Never when a well-read cue says "not this card". Otherwise, any one of these:

- **a.** It's ahead of the next card by `CONFIDENT_MARGIN`, and at least
  `CONFIDENT_SIGNALS` (2) of image, name, collector and year agree with it.
- **b.** The set and number name this exact printing, and the name agrees.
- **c.** The picture alone is very sure (`IMAGE_ALONE_SIMILARITY`) and no other
  printing of the same card is close.
- **d.** No card pictures to compare, the name read is near perfect
  (`NAME_ALONE_SCORE`), only one printing has that name, and anything else read
  (set, number, year) fits.
- **e.** An older card whose number (no bigger than the total printed after
  it), copyright year and name all fit, and no other printing of that card
  has that number. "205/350, 1993-2002, Goblin Piledriver" is Onslaught.

"Agrees" means agreement of at least `SIGNAL_AGREES` read at quality of at
least `SIGNAL_QUALITY`. Rarity, border and foil can veto but never count toward
the two, since they only narrow reprints down. The set symbol can veto too, and
for now doesn't count toward the two either, until it's been tried on enough
real photos (see "The set symbol" below).

So a Goblin Grenade from 2011 goes like this: the name finds all its
printings, the "140/249" and the 2011 copyright both fit M12 and nothing else,
so name plus number (or name plus year) is two agreeing cues and M12 pulls
ahead. If the bottom line was too blurry to read, only the name agrees, so it
shows the printings and asks.

## The set symbol

The symbol at the right end of the type line is the set (its colour is the
rarity, read separately). The scanner finds the symbol's blob there, fills it
in (holes count as inside), and scales it into a 32x32 square keeping its
proportions. Each candidate set's symbol is drawn the same way from
Scryfall's SVG (fetched once per set through `/api/set-symbol/<code>` and
kept). The score is overlap over union at the best of a few one-pixel shifts.

- A set fits at `SYMBOL_MATCH` (0.6) or above.
- It agrees with a candidate when that card's set fits and beats every other
  candidate set by `SYMBOL_MARGIN` (0.1); full agreement at that lead.
- It contradicts a candidate when another candidate set fits and beats this
  one's by the margin.
- With only one set among the candidates, a fit agrees and a poor fit says
  nothing (the read may be off).
- Cards in the 1993 frame get no symbol evidence: it has no symbol, or a
  different one. The 1997 frame (Tempest to Scourge) has it in the same place.
- Magic Online-only sets are never rivals.
- A read that fills almost all of its box is a blurred blob, not a shape (the
  white outline and the blur fill in the gaps). Its quality drops from
  `SYMBOL_BLOCKY_FILL` (84% filled) to nothing at `SYMBOL_SOLID_FILL` (96%),
  so a blob can't pick a round symbol over the real one. That's what made
  Mat's Onslaught Goblin Piledriver read as the Magic Online promo.
- Rarity colour is skipped for the 1993 frame and for cards before Exodus.

The debug panel shows the outline it read and the top sets it compared. Each
kept scan logs that outline (as 256 hex characters) so the matcher can be
trained on real photos later.

## What it did, and the numbers

Every snap in the queue has a "What it did" list: how it found the card (and
the shape and detail scores), which way up it was, what it read, what it
looked up, the top three guesses with their scores and reasons, and why it
was added or not. Each line is green, yellow or red, with the time it took.
A miss reads down to the first red line.

Ones it didn't add have Try again (works it out again from the sharpest frame
it kept, for the last six), Rescan later (a mark you can filter by eye) and
Dismiss. Above the list: the share added on their own, cards a minute, what a
100-card deck would take at that pace, and the average time per step.

## Turning the knobs

- Turn one at a time, then rescan the same few cards.
- Want it to ask less? Lower `CONFIDENT_MARGIN` or `CONFIDENT_SIGNALS`.
  Want it to add the wrong printing less? Raise them.
- A cue you don't trust: lower its bonus, or its quality, so it can't veto.
- `fuse.test.ts` and `orientation.test.ts` pin who wins in the cases that
  matter. If a change breaks one, that's the behaviour you changed.

The debug panel on /scan (with the debug flag on) shows each candidate's
score and every cue's agreement and quality for the last scan.

## Teaching it (training)

The points above are guesses. The standard way to replace guesses with real
numbers is **logistic regression**, which is the simplest kind of model and
easy to read:

1. Every scan saves a row per candidate: each cue's agreement times quality,
   plus whether that candidate was the card you kept (you tapped Add, or picked
   it from the list). Corrections, where you picked something other than the
   top card, are the most useful rows.
2. Fit the model on those rows. It hands back one weight per cue, which is the
   "how many points is this cue worth" number, learned instead of guessed.
3. Plot its predicted chance of being right against how often it actually was.
   Pick the confidence line where that's, say, 98% right.

How to do it here (all on your own device, nothing is sent anywhere):

1. On /scan with the debug view on, scan cards and keep them. When the top
   card is wrong, pick the right one from the list (or Undo and pick).
2. Open **Tune the scorecard** at the bottom of /scan and press
   **Download for training**.
3. Run `npm run scan:fit -- ~/Downloads/magic-vault-scans.json`.

It prints how often the scanner's own pick was right, how often the learned
weights would be, what each cue is worth next to the picture, and how sure
the learned weights were against how often they were right. Try the numbers
it suggests in the tuning panel first (they last until you close the tab),
and only copy them into `scoringConfig.ts` once rescans agree.

The tuning panel itself changes knobs for your tab only. A changed knob has a
pink outline and shows its usual value; **Put them all back** resets them.

Rough size: about 10 corrections per cue, so around 100 corrections, which is
roughly 1,000 scans if one in ten gets corrected. Re-check after any change to
the text reader or the picture model, since the cues shift.

### Part by part

Waiting for 100 corrections is slow, so each part of the card is also
checked on its own (`src/utils/recognition/teach.ts`). Every card you keep
(added on its own, picked from the list, or picked from the check later
pile) is a labelled example with no extra taps: the log keeps what each part
read (name, set code, collector number, copyright year, foil mark, set
symbol, rarity, border) and the card kept says what it should have read.
Undone cards don't count.

- **Right**: the read fits the card kept. The name counts at `NAME_AGREES`,
  a copyright year fits that year's release or the next, a set symbol only
  counts as read when its best fit reaches `SYMBOL_MATCH`.
- **Wrong**: it doesn't. The foil mark can only be caught when the printing
  doesn't come in that finish, since the log doesn't know which copy you have.
- **Not read**: the part read nothing. **Can't check**: something was read
  but the card's data doesn't say (an older log, a 1993-frame symbol).

In **Tune the scorecard**, **Teach it, part by part** shows:

- **The report card**: over your last 50 scans (change the number), each
  part's "right of read", like "Collector number: 41 of 44 right (6 not
  read)", and the part to teach next (the lowest share right, read at least
  3 times).
- **Recent scans**: open one to see each part it read next to what it should
  be, wrong ones in red. If the card kept was wrong, pick the right one from
  what it saw (or "Not any of these"). That re-labels the scan in the log
  only; your collection stays as it is.

There's no teach prompt after a scan, so it never slows scanning down. Like
the rest of the log, it only fills while the debug view is on.

`npm run scan:fit` prints the same report card over the whole log, and fits
each cue on its own too: only the scans where that cue told the candidates
apart, one weight. With one number to learn, ten scans where the year
mattered already say whether the year reader helps, without waiting for the
whole scorecard's 100.

What others do, from reading around:

- Most scanner apps match on the picture and admit they mix up reprints with
  the same art. They make fixing it a tap instead (ManaBox, TCG Machines).
- Narrowing to one name's printings before comparing anything else is the
  biggest single win reported (85% to 96% right in one paper).
- One scanner only adds on its own when the picture and the collector number
  agree and the next printing is clearly further away, which is our rule a.
- Throwing out blurry frames took one scanner's number reads from 33% to 79%
  right, which is why we wait for focus.
