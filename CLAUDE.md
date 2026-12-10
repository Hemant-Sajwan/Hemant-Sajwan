# CISSP Accelerator bootcamp: project notes for Claude

Read this first. It is the memory of this project: how everything fits together, what Hemant decided and how he likes
to work. Keep it up to date when something important changes (in the same pull request as the change).
Setup guides with step-by-step details are in `google-apps-script/*.md`; this file is the overview.

## The business in one paragraph
Hemant Sajwan runs a free (and a ₹97 paid) **2-day "CISSP Accelerator – Domain 1 Bootcamp"**, 2 hours a day, as
**automated webinars** (not said in ads or pages, not hidden either). People register on a landing page, get emails
and WhatsApp reminders, attend, and hear a **sales pitch on Day 2** for his paid CISSP program. Ads run on Meta.
He tells attendees his **weekend live classes run 9:30–11:30 AM IST**, so **never schedule a bootcamp session on a
weekend between 9 AM and 12 PM IST**.

## Current schedule (until the 5-batch plan below goes live)
| Batch key | Days | Start | Page | Ads (Meta campaigns) |
|---|---|---|---|---|
| `morning` | Mon–Tue | 11 AM IST = 1:30 PM SG/HK, 4:30 PM AEDT, 6:30 PM NZDT | `/fvm/` (free) | NZ Targeting, Australia NZ City Targeting – Copy, Singapore/Hongkong Campaign |
| `evening` | Wed–Thu | 7:30 PM IST = 6 PM UAE, 5 PM Saudi | `/fve/` (free) and `/` (paid ₹97, shows India time only) | UAE and Saudi Targeting Evng, QBOK Campaign (Qatar/Bahrain/Oman/Kuwait), India Paid (→ paid page) |

Australia/NZ daylight saving is handled automatically (AEDT↔AEST, NZDT↔NZST) on pages and in messages.

## Website (this repository → GitHub Pages → cisspaccelerator.com)
- `index.html` (paid), `fve/`, `fvm/`, `thank-you/`, legal pages, `free/` + `free-bootcamp/` (old URLs, redirect to
  `/fvm/` and `/fve/` keeping UTM tags), `old/` (archive of the earlier whitelabel-era pages). Shared: `bootcamp.js`,
  `bootcamp.css`, `bootcamp-v2.css`, `phone-countries.js`, `images/`.
- Each page's `window.BOOTCAMP` block: `day1` (current batch's Day 1, India time), `zones` (countries shown, time zones),
  `batch`. `bootcamp.js` rolls the dates to next week **8 hours before Day 1** and works out local times.
- Free form posts to the Apps Script web app (`FORM_ENDPOINT`), goes to the thank-you page after ≤1.5 s (keepalive).
  Form rejects malformed emails (dot next to @, double dots).
- Paid page buttons go to Razorpay (`PAYMENT_URL`, page `pages.razorpay.com/cisspaccelerator`), which redirects to `/thank-you/`.
- DNS at **Namecheap** (A records → GitHub Pages, `www` CNAME → hemant-sajwan.github.io, Facebook domain-verification TXT).
  `wa.` / `zoom.` subdomains pointed at the retired whitelabel (MyAppz) and are dead.
- Meta Pixel + Google Tag Manager on all pages; `Lead` fires on the thank-you page.

## Google Sheet "CISSP Bootcamp Registrations" + Apps Script
Three script files (Hemant pastes them; Apps Script file names in brackets):
`google-apps-script/registrations.gs` (Code.gs), `reminders.gs` (reminders), `emails.gs` (emails).
- **Tabs:** `Settings` (one row per batch: dates text, time text, Day 1/Day 2 start, Day 1 join link, Day 2 join link
  (Day 2 emails 12–15 and W3–W4; empty = Day 1 link), replay links; columns found **by heading**, so they can be moved),
  `morning-bootcamp`, `evening-bootcamp`, `WhatsApp replies` (filled by Pabbly), `Monthly summary`.
  Tabs are found by **name** (order doesn't matter; don't rename).
- **People belong to a batch by the exact "Bootcamp dates" text** in their row (matched against Settings).
- **Weekly switch** (`addNextBatches`), 8 h before Day 1: adds next week's Settings row (time text from `BATCH_ZONES`,
  join link copied), writes the closing batch's **yellow row**, moves later-batch rows below it, emails a notice.
  Old Settings rows are removed 7 days after Day 2.
- **Yellow row** (first cell, one item per line): leads + per country, purchases + where from, attendees at sales
  pitch + where from, ad spend (7 days before Day 1) + cost per lead. "No. of purchases" line is **blue** if any
  purchase, **red** if none once the bootcamp is over. Updates on tick (`onEdit`) and every 15 min.
- **Columns after Challenges:** Purchased (tick) → Purchased on (auto date) → Attendance Day 1 / Day 2 / at time of
  sales pitch (ticks) → Comments → Page, Status, Emails sent, Unsubscribed, Payment ID. Ticked Purchased = green row.
  Tick boxes only on real rows; new rows are written after the last real row (`writeRow`), never via appendRow.
- **Emails 2–20** (`emails.gs`): 2 at +1 h after registering; 3–5 at −4/−3/−2 days (only reach early registrants);
  6–10 day-before and Day 1 reminders; 11 Day 1 recap (needs replay link); 12–15 Day 2 reminders; 16 Day 2 replays;
  17 feedback; 18–20 sales. Sent only if due after the person registered; promos skip unsubscribed people.
  **Anyone ticked Purchased gets nothing after the purchase (11, 16–20 skipped, marked e.g. `16p`)**; untick within
  24 h sends the skipped email. Failed sends are marked `✗` and not retried (no alert storms).
- **WhatsApp:** confirmation template `bootcamp_registration`; reminders W1–W4 = 2 h and 15 min before each day
  (templates `bootcamp_day1_2hrs`, `bootcamp_day1_15min`, `bootcamp_day2_2hrs`, `bootcamp_day2_15min`, Utility).
  People who reply STOP (WhatsApp replies tab) are skipped. Number +91 93114 65059 (Meta Cloud API, own WABA).
- **Paid buyers:** Razorpay → Pabbly workflow "Razorpay → bootcamp sheet" → `handlePaid` (secret `PAID_SECRET`),
  booked into the `evening` batch; duplicate payment IDs ignored. Pabbly auto-retries failed tasks.
- **Locks:** the email run holds the script lock (can be minutes); row writes use the **user lock** so registrations,
  payments and moves never wait on it.
- **Meta ad spend:** read-only system-user token (app "Bootcamp sheet", `ads_read`) saved via **Bootcamp → Connect
  Meta ads**. Campaigns → batch by name words in `AD_CAMPAIGNS` (morning: NZ, Australia, Singapore, Hong Kong,
  Hongkong; evening: UAE, Saudi, India, QBOK). Monthly report on the 1st, 9 AM IST (email + Monthly summary tab):
  ad spend, leads, leads per country, cost per lead, purchases (by tick date), purchases per country.
- **SendMails** (app.sendmails.io, Acelle-style API, `api_token`): 89 h after Day 2 (not before 6 AM IST) each batch
  is added to list **TList** (email, first name), **excluding unsubscribed and Purchased**; existing contacts skipped;
  marked `TL`. Token via **Bootcamp → Connect SendMails**; manual catch-up **Bootcamp → Send a batch to SendMails**.
- **Bootcamp menu** (sheet): Move to another batch (updates row, places it with the new batch, resets Emails sent to
  "1, 2", new confirmation email + WhatsApp), Connect Meta ads, Send a batch to SendMails, Connect SendMails.
- Script Properties has >50 entries, so the editor shows them read-only: set secrets through the Bootcamp menu.
- Temporary Google errors are retried; support@ is only emailed after 3 failures in a row.

## How Hemant likes to work
- He is not a developer. Explain in plain language, step by step, with exact clicks. Short answers.
- **Content is his:** use his wording; only format it. Ask before changing anything he didn't ask for.
- **Show previews before anything goes live** (raw.githack link pinned to a commit + screenshots).
- Script changes: tell him exactly which files to paste (attach them with SendUserFile, or raw GitHub links), then
  **Deploy → Manage deployments → Edit → New version** if `doPost`/registration-path code changed; menu and timed
  code don't need a new deployment. Never ask for tokens in chat.
- Test every script change in the Node simulation before shipping (see below); reproduce bugs with the old code first.
- Times: always state IST and the audience's local times.

## Development workflow
- Branch `claude/modest-ptolemy-r4ueag`; open a PR to `main` and merge it with `gh api` (REST; the GitHub MCP tools
  are retired here). `main` is live on GitHub Pages within minutes.
- **Simulation:** `google-apps-script/dev/sim-harness.js` fakes Apps Script (sheets, triggers, mail, locks, UrlFetch,
  menus). Concatenate the three `.gs` files and `require` the harness from a small test script (usage in its header).
- Previews: put preview copies outside the live paths only on the branch, never merge them.

## Planned: 5 batches a week (start Mon 21 Dec 2026, waiting on EasyWebinar)
| Batch | Days | Time (IST) | Pages | Pitch |
|---|---|---|---|---|
| Morning A | Mon–Tue | 11 AM | /fvm | Tue |
| Morning B | Wed–Thu | 11 AM | /fvm | Thu |
| Evening A | Mon–Tue | 7:30 PM | /fve, paid | Tue |
| Evening B | Wed–Thu | 7:30 PM | /fve, paid | Thu |
| Weekend | Sat–Sun | 12 PM (both regions) | all pages | Sun |

Agreed details: pages show two choice **cards** (Next batch in that slot + Weekend batch) under the video, the same
choice at the top of the form (pre-selected), a one-line Next/Weekend summary in the bottom bar. Paid page: the button
under the cards goes **straight** to that batch's Razorpay page (second Razorpay page for the weekend; Pabbly passes
which page); other buttons open a small chooser with the current choice highlighted. Tabs: one per batch type
(rename `morning-bootcamp` → `morning-mon-tue`, `evening-bootcamp` → `evening-wed-thu`; new `morning-wed-thu`,
`evening-mon-tue`, `weekend-sat-sun`). Emails 3–5 stay as they are. Ad spend per batch: each region's spend shared
across its batches by lead count. Approved preview (commit 742bd81): `preview/fve|fvm|paid/index.html`.
Webinar platform: Demio until ~15 Dec, then **EasyWebinar** (Pro plan). Six recurring Simulive webinars, IST,
each starting 10 min early on purpose ("starting soon" screen; emails 6–9 and 12–15 explain the earlier time):
(Day 1)(E) Mon+Wed 7:20 PM, (Day 2)(E) Tue+Thu 7:20 PM, (Day 1)(M) Mon+Wed 10:50 AM, (Day 2)(M) Tue+Thu 10:50 AM,
(Day 1)(A) Sat 11:50 AM, (Day 2)(A) Sun 11:50 AM. First EasyWebinar batch: evening Wed 16–Thu 17 Dec. One **common
link** per webinar (name + email, straight in; EasyWebinar's own emails off). Attendance later via **Zapier** events
(Webinar Attended, Left Early, Clicked Offer, Missed Offer) → web app; API only on the Scale plan (not worth it).
**Paid flow (agreed):** our page collects name/email/phone + batch first (row "Awaiting payment"), then opens that
batch's Razorpay page pre-filled (`?name=&email=&phone=`; phone only pre-fills 10-digit Indian numbers, a `+` code
leaves it empty); Pabbly's payment is matched by email (then phone). Razorpay sends no page ID. Weekend Razorpay page:
`pages.razorpay.com/cisspaccelerator-we`.

## Open items
- Follow-up WhatsApp the day after Day 2 (waiting on wording; keep it Utility: about the session, offers only in replies).
- Optional "Bootcamp → Resend confirmation" menu item.
- Optional Bootcamps summary tab (columns proposed; waiting on order/percentages).
- Parked: add a trusted second Meta Business admin and remove the old agency (Get Me Rank) admins.
- Namecheap: delete the dead `wa`/`www.wa`/`zoom`/`www.zoom` CNAMEs (or redirect `wa` to the WhatsApp community).
