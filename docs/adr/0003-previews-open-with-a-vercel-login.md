# 0003: Previews open with a Vercel login, not a code

Dec 31, 2026. Mat asked for it: "since we have vercel pro, can we get reid a login for vercel and turn off the token check for previews?" The details below are Claude's calls, and Mat decides with the merge.

## Why it needed deciding
Previews are test builds, so they're closed to strangers. On the free Vercel plan only one outside person could get in with a login, so we built our own door: a code for Mat, a code for Reid, a key for CI. With Vercel Pro, Reid gets a free seat, and the door is code we no longer need to own.

## What we picked
Vercel's own login (Vercel Authentication), with Vercel's Standard Protection. Mat and Reid sign in to Vercel once and previews open. Everyone else gets Vercel's login page. The test-user picker stays.

> N.B. The lock is now a setting on Vercel, not code. Turn it off and every preview, old ones too, is open to anyone with the link. The Preview check asks a real preview as a stranger, and goes red if that ever happens.

> N.B. A Pro Viewer seat sees every project on the Vercel team, read only. Not only Magic Vault.

## How we got there
**Who gets in**
- **Keep the codes.** Lost: a code can be passed on, and changing one needs a redeploy.
- **Vercel's password option.** Lost: $20 a month, and it's one more thing to type.
- **Vercel's login.** Won: nothing to type, nothing to pay, and taking someone off the team closes the door.

**What it covers**
- **Previews only.** Lost: Vercel labels it "legacy", so it could go away one day.
- **Vercel's Standard Protection.** Won: Mat turned it on. It's the one Vercel recommends. It covers every preview and production's `vercel.app` addresses too. The live site, magic-vault.mathewmorris.com, stays open to everyone.

**How CI gets in**
- **GitHub proves who it is, no stored key (Vercel's Trusted Sources).** Lost, though we wanted it. The proof has to be sent with every single request and Vercel documents no cookie for it. From a browser test, that would also send it to every other site a page loads from, like Scryfall.
- **Vercel's automation key, sent as a header on everything.** Lost: that's what Vercel's docs show, and it hands Scryfall the key the same way.
- **The same key, traded once for a cookie.** Won: the key goes to Vercel in one request, and the browser only holds a cookie for that one preview.

## Proof
- [Vercel Authentication](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication): who gets in, and that it covers old deploys too
- [Pro Viewer seats](https://vercel.com/docs/rbac/access-roles): free, read only, can open and comment on previews
- [What each option covers and costs](https://vercel.com/docs/deployment-protection)
- [Trusted Sources](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/trusted-sources) and [the automation key](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)
- `e2e/preview-strangers.spec.ts`: a stranger is turned away from pages, the picker and the API on a real preview

What we gave up: Reid needs a Vercel account, and CI still has one stored key.

House rules behind it: lock down access so only what needs it has it, never expose keys in a public repo, always ask before spending, the safer option wins, and look for everything that depends on a thing before removing it.

## Look at it again when
- Vercel gives Trusted Sources a cookie. Then CI needs no stored key.
- Someone still uses the live site through a `vercel.app` address. They get Vercel's login now, and need magic-vault.mathewmorris.com instead.
- Someone needs a preview who shouldn't see the other projects on the team.

## Mat's grade
Not graded yet.
