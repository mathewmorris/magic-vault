# 0001: The big browser checks run on GitHub, not on Vercel previews

Dec 23, 2026. Mat's call.

## Why it needed deciding
Every push, docs included, had 80 browser tests open pages on its Vercel preview: about 250 page loads and 6 to 7 minutes of clicking around. That used up hosting time and database transfer that real visitors need.

## What we picked
The full set runs on GitHub's machines, against a local copy of the app. The preview gets one short check, about 20 page loads, once a PR is ready for review.

## How we got there
- **Keep testing on previews and pay for more hosting.** Lost: the tests shouldn't compete with the live site on any plan.
- **Run fewer tests.** Lost: they catch real bugs before a preview reaches Mat.
- **Everything on GitHub, nothing on the preview.** Lost: some things only show on a real preview, like the preview lock and the screenshots for the PR.
- **The full set on GitHub, one short check on the preview.** Won. The repo is public, so GitHub's standard machines are free for it.

## Proof
From PR 212: the look check passed 63 of 63 on GitHub, and the iPhone check passed 6 of 6.

What we gave up:
- PR checks use made-up EDHREC and Commander Spellbook answers. The optional EDHREC check asks the real one when you run it.
- The iPhone tests don't touch a real preview.
- The local cards are a small set, not a copy of production.

## Look at it again when
- A bug reaches production that a full run on the preview would have caught.
- The repo goes private, or GitHub changes what's free for public repos.
- The checks on GitHub get slow enough that PRs wait on them.

## Mat's grade
Not graded yet.
