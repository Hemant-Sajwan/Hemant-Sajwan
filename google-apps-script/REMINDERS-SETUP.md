# Reminder & follow-up emails: setup

Emails 2–20 go out automatically at their set times (see `emails.gs` for the wording and timing).
People only get the emails whose send time comes **after** they registered. Promotional emails
(2–5 and 18–20) have an unsubscribe link. Reminders and replay emails always go out.

The project now has **three** script files:

| File | What it is |
|---|---|
| `registrations.gs` | registrations, confirmation email, WhatsApp, paid buyers (as before) |
| `reminders.gs` | the timer that sends emails 2–20, the Settings tab, summaries, unsubscribe |
| `emails.gs` | the wording and timing of emails 2–20. **Edit this one to change an email.** |

## One-time setup (about 10 minutes)
1. **Extensions → Apps Script.** Replace everything in the existing file (`Code.gs`) with `registrations.gs`.
2. Click **+** next to *Files* → **Script**, name it `reminders`, and paste `reminders.gs`.
3. Click **+** again → **Script**, name it `emails`, and paste `emails.gs`. **Save** (💾).
4. Select **setupReminders** and click **Run**. Google asks for one new permission
   ("Allow this application to run when you are not present"). Allow it.
   This creates the **Settings** tab and the **Emails sent** / **Unsubscribed** columns, and switches on the timer.
5. **Fill in the Settings tab** (one row per batch, see below).
6. Run **showSchedule**. The log lists every email with its send time and books the first alarm. Check them.
7. Optional: run **previewAllEmails**. All 19 emails go to support@ only, so you can read them.
8. **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy.**
   (Needed for the unsubscribe link.)

## The Settings tab
| Column | Example |
|---|---|
| Batch | `evening` (don't change) |
| Registrations tab | `evening-bootcamp` (don't change) |
| Dates (exactly as on the page) | `28th & 29th Oct 2026 (Wed–Thu)`: **word for word** the same as on the landing page |
| Time (shown in emails) | `7:30 PM IST (India) / 6 PM GST (UAE)` |
| Day 1 starts | type `28/10/2026 19:30` (India time). It shows as *28 Oct 2026, 19:30* |
| Day 2 starts | `29/10/2026 19:30` |
| Day 1 join link (or "Join link") | the Day 1 webinar link (also used for Day 2 if the Day 2 join link is empty) |
| Day 1 replay link | copied forward every week (EasyWebinar links stay the same); only needed once per batch type |
| Day 2 replay link | copied forward every week, like the Day 1 replay link |
| Day 2 join link | the Day 2 webinar link, when Day 2 is a separate webinar (EasyWebinar). Day 2 emails 12–15 and WhatsApp W3–W4 use it |

## Each week: the dates change by themselves
**8 hours before Day 1** of a batch (morning: Monday 3:00 AM IST, evening: Wednesday 11:30 AM IST):
- the landing pages switch to next week's dates (same days and times), and
- the script adds a **new row** for next week's batch to the Settings tab: same time, join links and replay links.
  You get an email: **"Next … batch added"**.
- just before that, a **highlighted row** is added at the bottom of the batch's registrations tab with its lead count
  per country (see below). The same text is in the email.
  Each email address counts once; unfinished payments aren't counted; paid buyers' country comes from their phone code.

For the **morning** batch, the new row's **Time (shown in emails)** is worked out from its Day 1 for each country in
`REGION_ZONES` (top of `reminders.gs`), daylight saving included, the same way as on the `/fvm/` page:
e.g. `6:30 PM NZDT (New Zealand) / 4:30 PM AEDT (Australia) / 1:30 PM (Singapore & Hong Kong) / 11 AM IST (India)`,
which becomes NZST / AEST in April. The **evening** batch works the same way: `7:30 PM IST (India) / 6 PM (UAE) / 5 PM (Saudi Arabia)`.
Upcoming rows are kept up to date.

The current batch keeps its own row until its emails are done (a week after Day 2, then the row is removed),
so its people still get the replay, feedback and follow-up emails.

What you do:
1. **After each session**, paste the **replay link** into **that batch's row** (the older row, not next week's).
   If it's missing when the replay email is due, the email waits, you get a reminder, and it goes out within
   30 minutes of you adding the link.
2. If the new batch has a **different join link**, change it in the new row (before 24 hours before its Day 1).
3. To change the days or times, or skip a week: change `day1` (and `times`) in the BOOTCAMP block at the top of
   the landing page, and the batch's newest row in the Settings tab, then run **showSchedule**.
   `NEXT_BATCH_HOURS_BEFORE` at the top of `reminders.gs` sets the 8 hours (0 switches the new rows off).

## What you'll receive (at support@)
- After each email goes out: **who got it** and **who didn't** (and why).
- **Unsubscribed: name**, when someone clicks the unsubscribe link.
- **Add the Day 1/Day 2 replay link**, when a replay email is waiting.
- **Dates on the page don't match the Settings tab**, if someone registers with dates that differ.

## Good to know
- Copies of reminders are removed from the Sent folder (`KEEP_COPIES_IN_SENT: false` in `reminders.gs`).
  Confirmations stay there as before.
- The **Emails sent** column shows what each person got, e.g. `1, 2, 3, 6`. `2-` = skipped
  (registered too close to Day 1), `7✗` = failed.
- The script checks every 15 minutes (backup) in addition to its exact alarms.
- Google allows about 1,500 emails a day. On Day 1 and Day 2 everyone gets 5 emails, so a batch can have about 300 people.
- Booking link and the summary address are at the top of `reminders.gs` (`BOOKING_LINK`, `ADMIN_EMAIL`).

## Purchased, attendance and Comments
After **Challenges**, both registrations tabs have: **Purchased** (tick box), **Purchased on** (filled in by
itself when you tick Purchased; unticking clears it), **Attendance Day 1**, **Attendance Day 2**,
**Attendance at time of sales pitch** (tick boxes) and **Comments**. A ticked Purchased box turns the row light green.

Each yellow **Leads for …** row's first cell lists, one per line: the batch's leads and leads per country,
the number of purchases and where from, the number of attendees at the sales pitch and where from, and the ad
spend. Ticking or unticking a box updates it within a second or two (the 15-minute check refreshes it too).
Each email counts once. Paid buyers' Country is filled in from their phone code.

The **No. of purchases** line shows which bootcamps made money: **blue** as soon as there's a purchase, **red** if
there's none once the bootcamp is over (4 hours after Day 2 starts), normal colour before that.

**Ticking Purchased stops every email still to come for that person**: emails 11 (Day 1 recap & replay) and
16–20 (Day 2 replays, feedback request and the 3 sales emails). Buyers get the replays inside the program.
One tick covers all of a person's rows. Emails that already went out before the tick are, of course, sent.
Tick buyers soon after the Day 2 session: email 16 goes 4 hours after Day 2 starts (morning batch 3 PM IST,
evening batch 11:30 PM IST).
A later tick still stops the emails that haven't gone yet.
The "Emails sent" column shows a skipped email as e.g. `17p`.

**Ticked by mistake?** Just untick it. The tick is only looked at when an email is due, so unticking before then
changes nothing. If an email was already skipped, it is sent at the next check (within 15 minutes), as long as
that's within 24 hours of its send time, and you get a notice.

## Ad spend per bootcamp
Each yellow row also shows **Ad spend** and **Cost per lead** for that batch, once the Meta token is set up
(see below). A batch's spend = its campaigns over the 7 days before its Day 1 (after each switch, the ads
already bring people to the next dates). It shows "(so far)" until a day after Day 1, then it's final.
Campaigns are matched by words in their names, set in `AD_CAMPAIGNS` at the top of `reminders.gs`:
morning = "NZ", "Australia", "Singapore", "Hong Kong", "Hongkong"; evening = "UAE", "Saudi", "India", "QBOK". Spend from campaigns that match neither is
listed in the weekly "Next … batch added" email.

## Monthly report (1st of each month, 9 AM IST)
An email to support@ and a row in the **Monthly summary** tab for last month: Meta ad spend, total leads (each
email once, by registration date), leads per country, cost per lead, total purchases and purchases per country.
A purchase counts in the month you ticked **Purchased**: ticking it fills in **Purchased on** (far right) by
itself, unticking clears it. Ticks from before that column existed count by the registration date.
Run **monthlyReport** any time to see the previous month.

**Ad spend** needs a read-only Meta token (once):
1. business.facebook.com → **Business settings → Users → System users → Add**: name `Reports`, role **Employee**.
2. Select it → **Assign assets → Ad accounts →** your ad account → only **View performance** → Save.
3. **Generate new token** → pick your app → tick only **ads_read** → expiry **Never** → copy the token.
4. Apps Script → **Project Settings → Script Properties → Add**:
   `META_ADS_TOKEN` = the token, `META_AD_ACCOUNT_ID` = the ad account number (Ads Manager, top left).
5. Run **monthlyReport** to check.

## WhatsApp reminders (W1–W4)
One WhatsApp message 2 hours and 15 minutes before Day 1 and Day 2 (times in `emails.gs`, `WHATSAPP_REMINDERS`).
They go to everyone in the batch with a phone number, once per person, except people who replied **STOP**
(read from the *WhatsApp replies* tab). "Emails sent" shows them as W1–W4; you get a summary for each, like
the emails. `SEND_WHATSAPP_REMINDERS` at the top of `reminders.gs` switches them off (`false`).

The wording lives in WhatsApp Manager. Four templates, category **Utility**, language **English** (same as
`bootcamp_registration`), variable type **Number**. {{1}} = first name. In the 2-hour ones {{2}} = the batch's
**Time (shown in emails)** and {{3}} = its **Join link**; in the 15-minute ones {{2}} = the Join link. All come from
the Settings tab each time a reminder goes out (change them there; the templates stay as they are).

| Template name | Body |
|---|---|
| `bootcamp_day1_2hrs` | Hi {{1}} 👋<br><br>Just a quick reminder: Day 1 of the CISSP Domain 1 Bootcamp starts in 2 hours, at {{2}}.<br><br>Here's your joining link:<br>{{3}}<br><br>Reply STOP if you'd rather not get these reminders. |
| `bootcamp_day1_15min` | Hi {{1}}, we go live in 15 minutes! 🎥<br><br>Day 1 of the CISSP Domain 1 Bootcamp is about to start.<br><br>Join here:<br>{{2}}<br><br>Reply STOP if you'd rather not get these reminders. |
| `bootcamp_day2_2hrs` | Hi {{1}} 👋<br><br>Day 2 of the CISSP Domain 1 Bootcamp starts in 2 hours, at {{2}}.<br><br>Here's your joining link:<br>{{3}}<br><br>Reply STOP if you'd rather not get these reminders. |
| `bootcamp_day2_15min` | Hi {{1}}, Day 2 goes live in 15 minutes! 🎥<br><br>Join here:<br>{{2}}<br><br>See you inside. Reply STOP if you'd rather not get these reminders. |

You can change the wording in WhatsApp Manager any time (it's re-approved), but keep the names and the {{ }} numbers.
Run **testWhatsAppReminders** to send all four to `WHATSAPP_TEST_NUMBER`.

## Moving someone to another batch
Click any cell in the person's row (morning or evening tab), then **Bootcamp → Move to another batch**. Pick the
new batch from the list (the next 4 weeks of both batches) and confirm. The script:
- sets their **Bootcamp dates** and **time** to the new batch and moves the row next to that batch's other registrations
  (in the other tab for morning ⇄ evening; at the bottom if nobody has registered for that batch yet),
- resets **Emails sent** to `1, 2`, so they get the new batch's emails and WhatsApp reminders (and nothing more from the old one),
- adds "Moved from … on …" to **Comments**,
- sends a new confirmation email ("Your new bootcamp dates…", opening with "As requested, you've been moved…") and the
  WhatsApp confirmation with the new dates, and shows whether both went out.

## SendMails (a day after the last email)
A day after a batch's last email (89 hours after Day 2 starts, but not before 6 AM IST: evening batch Monday
~12:30 PM IST, morning batch Saturday 6 AM IST), its people are added to the **TList** list in SendMails (`SENDMAILS_LIST` in `reminders.gs`)
with email and first name. Left out: people who unsubscribed and people ticked **Purchased**. Anyone already in
TList is skipped; each person is marked **TL** in "Emails sent". You get a summary email.

- **Bootcamp → Connect SendMails (API token):** paste the API token from SendMails (Campaign API). It checks it can see TList.
- **Bootcamp → Send a batch to SendMails:** send a batch from the Settings tab now (e.g. one that finished before
  SendMails was connected). People already added are skipped.

