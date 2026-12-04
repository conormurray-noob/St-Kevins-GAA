# St. Kevin's Website — Roadmap & Open Items

Logged 11 November 2026 after the committee presentation.

## Waiting on people

| Item | Who | Notes |
| --- | --- | --- |
| Club history for the website | James O'Donnell | Goes in "Who We Are" on Our Club (admin → ⚙️ Club Details / page text) |
| Foireann membership link | Sinéad (confirm) | Set to foireann.ie/user-home — the link the club's own notices use. If Sinéad has a club-specific link, swap it in admin → ⚙️ Club Details |
| Mentor contacts for each team | Team mentors / secretary | Admin → 👥 Teams & Mentors. Get each mentor's consent before publishing a phone number |
| ~~Club Notes WhatsApp invite link~~ | Done | Live on site + QR; print QR at public/whatsapp-club-notes-qr.png |
| Regenerate the DecapBridge GitHub token | Conor | Token expired 22 Oct 2026; permissions fixed 11 Nov. Regenerate, paste into DecapBridge → site settings |
| Real photos, policy documents, training schedule, membership prices, Saints opening hours | Committee | See committee question list |

## To build / decide

- [x] Tags on news articles (U14 Boys, U14 Girls, Senior, Ladies, etc.) with filtering
- [x] Teams & mentors contacts section
- [x] WhatsApp Club Notes sign-up button (shows once the invite link is added)
- [x] Membership link slot for Foireann
- [ ] Admin login for pro.stkevins.kildare@gaa.ie (DecapBridge invite)
- [ ] Move to the stkevinsgfc.ie domain (registered with Blacknight) — see "Domain switch" below
- [ ] ClubZap alternatives — research in progress
- [ ] Pitch-booking platforms that can hook into the site (TimeTree has no API) — research in progress
- [ ] Optional: email-to-website news posting
- [ ] Optional: Stripe payments for astro hire

## Netlify credits (checked 4 Dec 2026)

Free plan = 300 credits/month, 15 per production deploy (~20 deploys), plus
traffic. If credits run out, Netlify **takes every site on the account offline
until the month resets**. We were using ~195–225/month on rebuilds alone.

- ✅ Fixtures + lotto now load live from GitHub; netlify.toml skips rebuilds
  when only those files change → the nightly sync no longer costs credits.
- Remaining cost: one rebuild per admin Publish (news etc.). ~10–15 posts a
  month is fine; busier than that → batch edits, or Netlify Personal
  ($9/mo, 1,000 credits, auto-recharge instead of pausing), or move to
  Cloudflare Pages (free, 500 builds/mo, no bandwidth cap — but the two
  forms would need a new home).
- Check usage: Netlify → team → Usage & billing.

## Research (4 Dec 2026) — running the lotto through our website

- Club needs a **District Court lottery licence** (jackpot > €5,000 Garda
  permit limit): ≥25% to the club, ≤25% expenses incl. provider fees, 18+ only.
- **Don't build our own:** Stripe lists lotteries as prohibited (charity
  raffles need approval), plus fair-draw, payout, licence-record and GDPR
  burden. High risk, small saving.
- ✅ **Done:** ClubZap's ticket shop is embedded on our Lotto page
  (`?iframe=1`) so players stay on our site. **Needs a real purchase test on
  iPhone + Android** (checkout/3-D Secure inside an embed can fail on Safari).
- Before the next licence/contract renewal: written quotes from ClubZap,
  Clubforce (€25/mo), TidyHQ (€49/mo + 1% + 20c). Ask: who holds our licence
  and when it expires; ClubZap's actual annual fee; data/subscription export.

## Research (11 Nov 2026) — ClubZap alternatives

- Lotto licensing sits with the club (District Court/Garda permit), not the
  software, until the new regulator (GRAI) takes over, expected 2027–28.
- **Recommended:** keep ClubZap for the lotto (and the app if push notifications
  matter); drop its website. Ask ClubZap for a lotto-only price.
- If leaving ClubZap entirely: Clubforce Fundraising (€25/mo, established
  Irish GAA lotto) or cheaper link-outs: TidyHQ (free / €49/mo + fees),
  LocalLotto / KlubFunder. Get an Irish permit-compliance statement + full
  fee rate before switching.
- Not suitable: Pitchero lotto (UK only), Spond/Teamer (no lotto),
  Club & County (mainly a website — duplicates ours).

## Research (11 Nov 2026) — pitch booking

- **Recommended:** SimplyBook.me Basic (~€12/mo; Standard ~€25/mo over 100
  bookings/mo) — astro/hall as resources, Stripe for external hire, approval,
  embed widget, Google Calendar sync → public iCal the site calendar can merge.
  Confirm Stripe + approval together in the 7-day trial.
- GAA-specific: ClubManager 365 (from €15–20/mo, approval +€5) — better for
  team allocation than paid public hire.
- Too expensive: Bookteq (from £100/mo), Skedda/AllBooked ($99+/mo).
- Free fallback: a public Google Calendar per facility (site merges the iCal
  feeds) + request form + Stripe Payment Link for astro hire.
- SportsKey is ClubZap's booking partner — worth a quote if keeping ClubZap.

## Domain switch: stkevinsgfc.ie (Blacknight)

What's there today (checked 11 Nov 2026):

- Website: stkevinsgfc.ie points at ClubZap (AWS addresses; `www` → a Heroku host).
- **DNS is not managed at Blacknight.** The nameservers are DNSimple
  (ns1–ns4.dnsimple.com), most likely set up by ClubZap. Blacknight is the
  registrar, but changes made in Blacknight's DNS panel won't take effect
  while the nameservers point elsewhere.
- **The domain receives email:** MX → `inbound-smtp.cp.blacknight.com`. Any
  @stkevinsgfc.ie mailboxes must keep working through the move.

Steps:

1. ✅ Nightly lotto sync now reads ClubZap's own address
   (stkevinsgfckildare.clubzap.com/draws), so the domain move won't break it.
2. Decide whether ClubZap stays (lotto, app) — see ClubZap alternatives.
3. Find out who controls the DNSimple account (ask ClubZap support). Then
   either (a) ask ClubZap to change the records, or (b) better long-term:
   point the nameservers back to Blacknight in the Blacknight control panel,
   **after** recreating the MX record (and any SPF/TXT records — export the
   current zone first) in Blacknight DNS so email doesn't drop.
4. Netlify → Domain management → Add `stkevinsgfc.ie` and `www.stkevinsgfc.ie`;
   set the A / CNAME records it shows. HTTPS certificate is automatic.
5. Update `site_url` in `public/admin/config.yml` and the DecapBridge
   "Decap CMS login URL" to the new domain.
6. Tell ClubZap the lotto/app should carry on at stkevinsgfckildare.clubzap.com.
   **Today that address redirects to stkevinsgfc.ie** — ClubZap must stop the
   redirect BEFORE the switch, or the embedded lotto shop and the nightly
   lotto sync will both land on our own site and break. Then update
   admin → ⚙️ Club Details → "Lotto shop to embed".
