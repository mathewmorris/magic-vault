# Real card photos

Mat's own photos of real cards, good and bad, and what each one is. The
scorecard test (`../../realCards.scorecard.test.ts`) puts every photo through
the scanner's steps that run in Node and prints a pass or a miss for each:

- **find**: OpenCV finds the card, corners within 5% of the card's height. On a
  phone the pose model helps too, so a miss here is OpenCV's alone.
- **upright**: the flattened card is read the right way up.
- **set**: the set symbol's best match is the card's own set, out of every
  symbol in `../set-symbols`. A set with no symbol on file shows as `–`.

Name and collector number need the OCR, which runs only in the browser, so
they aren't graded here yet.

## Adding a photo

```
npm run scan:add-card -- photo.jpg --name "Wood Elves" --set khc --number 254 \
  --looks bad --trouble "glare,blue sleeve"
```

Add `--corners x,y,x,y,x,y,x,y` with the card's corners in the photo, or leave
it off and OpenCV guesses them (check the guess). Add `--upside-down` when the
card is upside down in the photo. The repo is public, so the script keeps only
the card and a thin margin, shrunk to 900 px at most.

Then run `npx jest realCards.scorecard`, and list the parts that pass in the
card's `expect`. Those must keep passing, so a change that breaks one fails
the build. Leave a part out when it misses: the scorecard still shows it, as
something to fix.

A new set needs its symbol in `../set-symbols`: Scryfall's SVG drawn 128 px
tall, kept as a PNG with its shape in the alpha channel.
