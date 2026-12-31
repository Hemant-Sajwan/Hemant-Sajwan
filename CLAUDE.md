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

## Schedule: 5 batches a week (live from Mon 14 Dec 2026; first new batches Wed 16 Dec)
| Batch key | Tab | Days | Start (IST) | Pages | Webinars (EasyWebinar) |
|---|---|---|---|---|---|
| `morning` | `morning-mon-tue` | Mon–Tue | 11 AM = 1:30 PM SG/HK, 4:30 PM AEDT, 6:30 PM NZDT | `/fvm/` | (Day 1)(M), (Day 2)(M) |
| `morning-wed-thu` | `morning-wed-thu` | Wed–Thu | 11 AM | `/fvm/` | (Day 1)(M), (Day 2)(M) |
| `evening-mon-tue` | `evening-mon-tue` | Mon–Tue | 7:30 PM = 6 PM UAE, 5 PM Saudi | `/fve/`, `/` (paid) | (Day 1)(E), (Day 2)(E) |
| `evening` | `evening-wed-thu` | Wed–Thu | 7:30 PM | `/fve/`, `/` (paid) | (Day 1)(E), (Day 2)(E) |
| `weekend` | `weekend-sat-sun` | Sat–Sun | 12 PM (all regions) | all pages | (Day 1)(A), (Day 2)(A) |

Keys `morning`/`evening` kept from the 2-batch era so their saved properties carry over. Sales pitch on Day 2.
Ads by region (`AD_CAMPAIGNS`): morning = NZ Targeting, Australia NZ City Targeting – Copy, Singapore/Hongkong
Campaign; evening = UAE and Saudi Targeting Evng, QBOK Campaign, India Paid (→ paid page).
EasyWebinar (Pro plan, ids: E 210001/210002, M 210009/210010, A 210012/210013 for Day 1/Day 2): six recurring Simulive webinars, each starting 10 min early on purpose ("starting soon"
screen; emails 6–9 and 12–15 explain the earlier time): (E) 7:20 PM Mon+Wed / Tue+Thu, (M) 10:50 AM Mon+Wed / Tue+Thu,
(A) 11:50 AM Sat / Sun. One **common link** per webinar (name + email, straight in; EasyWebinar's emails off), pasted
into the Settings Day 1 / Day 2 join link columns. Attendance comes through the **EasyWebinar connector in Claude** (see
"Attendance from EasyWebinar" below); Zapier not needed.
Australia/NZ daylight saving is handled automatically (AEDT↔AEST, NZDT↔NZST) on pages and in messages.

## Website (this repository → GitHub Pages → cisspaccelerator.com)
- **Instagram:** bio link `cisspaccelerator.com/we` = `we/` (weekend batch only, free for all, Page "Instagram"; shows and
  sends only the visitor's region times via `BOOTCAMP.regions`: phone country, else device time zone; outside the
  regions the card shows all six and the form sends India time). "See weekday batches" → `join/` (region chooser:
  India → `/`, Middle East → `/fve/`, Asia-Pacific → `/fvm/`, suggested by time zone, query string passed on).
- `index.html` (paid), `fve/`, `fvm/`, `thank-you/`, legal pages, `free/` + `free-bootcamp/` (old URLs, redirect to
  `/fvm/` and `/fve/` keeping UTM tags), `old/` (archive of the earlier whitelabel-era pages). Shared: `bootcamp.js`,
  `bootcamp.css`, `bootcamp-v2.css`, `phone-countries.js`, `images/`.
- Each page's `window.BOOTCAMP` block: `slots` (the page's weekday batches: key + a Day 1, India time), `weekend`,
  `zones` (countries shown; `short` = name in the form, `""` hides it). `bootcamp.js` rolls each date to next week
  **8 hours before Day 1**, offers the earliest weekday slot and the weekend as two **cards**
  (`[data-batch-cards]`), sorted by date: the sooner one first, tagged "Next batch (Weekdays)" or "Next batch (Weekend)" and pre-selected; the other
  tagged "Weekday batch" / "Weekend batch" (bottom bar: "Next:" + "Weekday:" or "Weekend:"), the same choice at the top of the form (`[data-batch-opts]`) and a Next/Weekend summary in
  the bottom bar (`[data-batch-summary]`). The chosen batch's key, dates and times go with the form.
- Free form posts to the Apps Script web app (`FORM_ENDPOINT`), goes to the thank-you page after ≤1.5 s (keepalive).
  Form rejects malformed emails (dot next to @, double dots).
- Paid page: the same form first (posts a **"Payment pending"** row, page "Paid bootcamp"), then opens the chosen
  batch's Razorpay page (`PAYMENT_URLS`: weekday → `pages.razorpay.com/cisspaccelerator`, weekend →
  `…/cisspaccelerator-we`) pre-filled `?name=&email=&phone=`. Phone pre-fills only for +91 numbers (10 digits;
  Razorpay itself leaves non-mobile numbers, e.g. starting with 1–5, empty). Razorpay redirects to `/thank-you/`.
- DNS at **Namecheap** (A records → GitHub Pages, `www` CNAME → hemant-sajwan.github.io, Facebook domain-verification TXT).
  CAA records allow sectigo.com and **letsencrypt.org** (GitHub Pages certificates need the latter).
  `wa.cisspaccelerator.com` (CNAME → hemant-sajwan.github.io) is served by the public repo **Hemant-Sajwan/wa-redirect**
  and redirects to the WhatsApp community (old WhatsApp confirmations link to it). `zoom.`/`www.wa` records deleted.
- WhatsApp community link: `https://chat.whatsapp.com/JMlNHqjLhQwAamcQGyh7eD` (thank-you page, confirmation email,
  and since 16 Dec the `bootcamp_registration` template text in WhatsApp Manager; also in wa-redirect).
- Meta Pixel + Google Tag Manager on all pages; `Lead` fires on the thank-you page.

## Google Sheet "CISSP Bootcamp Registrations" + Apps Script
Three script files (Hemant pastes them; Apps Script file names in brackets):
`google-apps-script/registrations.gs` (Code.gs), `reminders.gs` (reminders), `emails.gs` (emails).
- **Tabs:** `Settings` (one row per batch: dates text, time text, Day 1/Day 2 start, Day 1 join link, Day 2 join link
  (Day 2 emails 12–15 and W3–W4; empty = Day 1 link), replay links; columns found **by heading**, so they can be moved),
  one tab per batch type (table above), `WhatsApp replies` (filled by Pabbly), `Monthly summary`, `Daily leads`
  (`updateDailyLeads`, every 15 min: per IST day, newest on top: total, Meta ad spend that day, cost per lead (spend ÷ leads minus Instagram) (whole account, `time_increment=1`, last 30 days, Meta asked at most hourly (`DAILY_SPEND_AT`); days with spend but no leads get a row; Meta down = old figures kept), leads per country, Instagram (organic) counted
  separately, then leads per batch tab (`DAILY_TABS`; Instagram counts in weekend); each email once a day, Payment pending left out; days older than 30 days are never rewritten).
  Tabs are found by **name** (order doesn't matter; don't rename). `ensureFiveBatches` (runs once, property
  `FIVE_BATCHES_READY`) renamed `morning-bootcamp`/`evening-bootcamp`, created the new tabs and first Settings rows.
- **People belong to a batch by their tab + the exact "Bootcamp dates" text** (Mon–Tue morning and evening share the
  same dates text, so per-batch property keys include the key/tab). Weekend times are per person: worked out from
  the region of their own "Bootcamp time" text (`personTime`; paid/India-only rows get India time only).
- **Weekly switch** (`addNextBatches`), 8 h before Day 1: adds next week's Settings row (time text from `REGION_ZONES`,
  join and replay links copied), writes the closing batch's **yellow row**, moves later-batch rows below it, emails a notice.
  Old Settings rows are removed 7 days after Day 2.
- **Yellow row** (first cell, one item per line): leads + per country, "From Instagram: n" (if any), purchases + where from, attendees at sales
  pitch + where from, ad spend (7 days before Day 1) + cost per lead. "No. of purchases" line is **blue** if any
  purchase, **red** if none once the bootcamp is over. Updates on tick (`onEdit`) and every 15 min.
- **Blue line** under each yellow row (`writeNextBatchLine`, at the weekly switch): "Next bootcamp: 30th & 31st Dec 2026
  (Wed–Thu), 7:30 PM IST" (IST only); that batch's people go below it, so an empty batch still shows. A one-time
  catch-up (`addMissingNextLines`, property `NEXT_LINES_READY`) added it for batches switched before it existed.
- **Columns after Challenges:** Purchased (tick) → Purchased on (auto date) → Attendance Day 1 / Day 2 / at time of
  sales pitch (ticks) → Lead type → % watched → Comments → Page, Status, Emails sent, Unsubscribed, Payment ID.
  A new heading in `COLUMNS` is inserted next to the one before it (`addMissingHeadings`).
- **Attendance from EasyWebinar** (`handleAttendance`, doPost `action: "attendance"`, no secret on purpose: it only
  ticks boxes and raises "% watched" for people already in the batch, never unticks/adds/emails; `dry: true` reports only).
  Records `{email, day, start (webinar start, IST), live %, joined, replay %}`; the batch is the Settings row whose Day 1/2
  is 10 min after `start`. Ticks: Day 1/2 = watched live; at sales pitch = Day 2 live ≥ 74% (pitch at 1:36 of 2:08:51
  morning/weekend, 1:46:27 of 2:23:40 evening). "% watched" e.g. "Day 1: 94% · Day 2: — + replay 60%".
  **Lead type** (`refreshLeadTypes`, every 15 min once the first real update set `ATTENDANCE_READY`, from 150 min after Day 1 until 10 days after Day 2): Bought (Purchased),
  Hot (Day 1 + Day 2 ≥ 74%, live or replay), Warm (≥ 50% of a day), Cold (the rest). Fed by scheduled tasks in
  Claude (EasyWebinar connector, `search_attendees`) at 1:34 PM + 10:14 PM IST Mon–Thu and 2:34 PM IST Sat–Sun (scheduled tasks trig_01JfmrxypgnHqK9i1uC166zc,
  trig_01CvyvG5CDESGvbUZ3UcQ2US, trig_01VmAAGbema2hskeRt7kspCB; fresh session each run, 5-day window, attended only;
  the EasyWebinar connector must be added to each task in its settings; network needs script.google.com + script.googleusercontent.com).
  EasyWebinar's own hot/warm/cold and engagement analytics are not available through the connector. Ticked Purchased = green row.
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
  matched to the newest "Payment pending" row (≤14 days) by email, then last 10 phone digits; that row becomes PAID
  in its chosen batch. No match → booked into the next evening batch (Mon–Tue or Wed–Thu) and Hemant gets an email.
  Pending rows get no emails and aren't counted. Duplicate payment IDs ignored. Pabbly auto-retries failed tasks.
- **Run order** (`runEmailSchedule`): weekly switch, then **emails first**, then the tidying-up jobs (ad spend, SendMails,
  yellow rows, Daily leads, Lead type), each only while the 4.5-min budget lasts (rest next run). A summary email is
  only sent if someone was sent to or failed (no "0 people" notices).
- **Locks:** the email run holds the script lock (can be minutes); row writes use the **user lock** so registrations,
  payments and moves never wait on it.
- **Meta ad spend:** read-only system-user token (app "Bootcamp sheet", `ads_read`) saved via **Bootcamp → Connect
  Meta ads**. Campaigns → region by name words in `AD_CAMPAIGNS` (morning: NZ, Australia, Singapore, Hong Kong,
  Hongkong; evening: UAE, Saudi, India, QBOK); each region's spend is shared across its batches (weekend included)
  by their share of that region's leads in the 7-day window. Instagram rows (Page "Instagram", `NOT_FROM_ADS`) get no
  ad spend share and are left out of the yellow row's cost per lead (the monthly report still counts all leads). Monthly report on the 1st, 9 AM IST (email + Monthly summary tab):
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

## Open items
- Follow-up WhatsApp the day after Day 2 (waiting on wording; keep it Utility: about the session, offers only in replies).
- Optional "Bootcamp → Resend confirmation" menu item.
- Optional Bootcamps summary tab (columns proposed; waiting on order/percentages).
- Parked: add a trusted second Meta Business admin and remove the old agency (Get Me Rank) admins.
