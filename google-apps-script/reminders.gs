/**
 * CISSP Accelerator – reminder & follow-up email engine
 * ------------------------------------------------------------------
 * Paste this whole file into a THIRD script file in the same Apps Script project
 * (Files "+" → Script → name it "reminders"). The wording of the emails is in emails.gs.
 *
 * How it works
 *   - Each batch (5 a week, see BATCH_TYPES) has ONE row in the "Settings" tab: the dates as shown on the
 *     page, the time shown in emails, the exact Day 1 and Day 2 start, the join link and the replay links.
 *   - People belong to a batch when the "Bootcamp dates" in their row matches the Settings row.
 *   - Every email has a send time (see emails.gs). The script books an alarm for the next email that is
 *     due, sends it, then books the next one. A backup check every 15 minutes catches anything missed.
 *   - People only get emails whose send time is AFTER they registered (email 2: 1 hour after they
 *     registered, skipped if that would be after Day 1 starts).
 *   - Promotional emails get an unsubscribe link and skip people who unsubscribed.
 *   - Replay emails wait until the replay link is in the Settings tab (you get a reminder to add it).
 *   - After each email goes out you get a summary: who got it and who didn't.
 *
 * One-time setup: run "setupReminders" (see REMINDERS-SETUP.md).
 */

var REMINDER_SETTINGS = {
  ADMIN_EMAIL: "support@hemantsajwan.com",   // where summaries and notifications go
  BOOKING_LINK: "https://calendly.com/hemantsajwan/",
  // The web app link (same as FORM_ENDPOINT on the free page). Used for the unsubscribe link.
  WEB_APP_URL: "https://script.google.com/macros/s/AKfycbwyXSlj3sdRX9tlnjn1vcxH-lNPv9L3GgrGsti_2AuO_f01eqbJaI7hnHNfP-lGlWT0Pw/exec",
  KEEP_COPIES_IN_SENT: false,   // false = reminders don't stay in the Sent folder (confirmations still do)
  TIME_ZONE: "Asia/Kolkata",
  SETTINGS_TAB: "Settings",
  LATE_LIMIT_HOURS: 24,         // after-session emails are dropped if they're this late (e.g. script was off)
  // Next week's batch: this many hours before Day 1, a new row (same days and times, one week later) is
  // added to the Settings tab. The landing pages switch to the new dates at the same moment. 0 = off.
  NEXT_BATCH_HOURS_BEFORE: 8,
  // Meta ad spend: a campaign belongs to a region (morning page countries / evening page countries) if its name
  // contains one of these words (not case-sensitive). Each region's spend is shared across the batches its leads
  // chose, by number of leads. Spend that matches neither is listed in the weekly "Next … batch added" email.
  AD_CAMPAIGNS: { morning: ["NZ", "Australia", "Singapore", "Hong Kong", "Hongkong"], evening: ["UAE", "Saudi", "India", "QBOK"] },
  // The two regions and their time zones, the same list and order as on the landing pages (daylight saving
  // worked out for each date). abbr: [standard, daylight saving]; no abbr = none shown.
  REGION_ZONES: {
    morning: [
      { tz: "Pacific/Auckland", label: "New Zealand", abbr: ["NZST", "NZDT"] },
      { tz: "Australia/Sydney", label: "Australia", abbr: ["AEST", "AEDT"] },
      { tz: "Asia/Singapore", label: "Singapore & Hong Kong" },
      { tz: "Asia/Kolkata", label: "India", abbr: ["IST"] }
    ],
    evening: [
      { tz: "Asia/Kolkata", label: "India", abbr: ["IST"] },
      { tz: "Asia/Dubai", label: "UAE" },
      { tz: "Asia/Riyadh", label: "Saudi Arabia" }
    ]
  },
  // The 5 batches a week (the key is the "Batch" column of the Settings tab; tabs: SETTINGS.TABS in registrations.gs).
  // region: whose times the emails show ("" = weekend: each person gets the times of the page they registered on).
  // first: Day 1 of the batch's first week (India time); its Settings row is added by itself if it's missing.
  BATCH_TYPES: {
    morning:           { name: "Morning Mon–Tue", region: "morning" },
    "morning-wed-thu": { name: "Morning Wed–Thu", region: "morning", first: "16/12/2026 11:00" },
    "evening-mon-tue": { name: "Evening Mon–Tue", region: "evening", first: "21/12/2026 19:30" },
    evening:           { name: "Evening Wed–Thu", region: "evening" },
    weekend:           { name: "Weekend Sat–Sun", region: "",        first: "19/12/2026 12:00" }
  },
  SEND_WHATSAPP_REMINDERS: true,
  // SendMails: a day after a batch's last email, its people (except unsubscribed and Purchased) are added to
  // this list. Connect with Bootcamp → Connect SendMails. "" = off.
  SENDMAILS_LIST: "TList",
  SENDMAILS_URL: "https://app.sendmails.io/api/v1",
  SENDMAILS_NOT_BEFORE_HOUR: 6,   // never before 6 AM India time (a 4 AM export waits until 6 AM)  // WhatsApp reminders W1–W4 (emails.gs); needs the 4 approved templates
  KEEP_OLD_BATCH_DAYS: 7        // a batch's row is removed this many days after its Day 2 (all its emails are done)
};

/** Everything with a send time: the emails, plus the WhatsApp reminders when they're switched on. */
function scheduleItems() {
  return EMAILS.concat(REMINDER_SETTINGS.SEND_WHATSAPP_REMINDERS && typeof WHATSAPP_REMINDERS !== "undefined" ? WHATSAPP_REMINDERS : []);
}
function label(e) { return (e.whatsapp ? "WhatsApp " : "Email ") + e.id; }

var SETTINGS_HEADINGS = ["Batch", "Registrations tab", "Dates (exactly as on the page)", "Time (shown in emails)",
  "Day 1 starts", "Day 2 starts", "Day 1 join link", "Day 1 replay link", "Day 2 replay link", "Day 2 join link"];
// The Settings columns are found by their heading, so they can be moved or (for the join link) renamed.
// field: [heading, other accepted headings...]; a heading is matched ignoring case and anything in brackets.
var SETTINGS_FIELDS = {
  key: ["Batch"], tab: ["Registrations tab"], dates: ["Dates (exactly as on the page)"], time: ["Time (shown in emails)"],
  day1: ["Day 1 starts"], day2: ["Day 2 starts"], join_link: ["Day 1 join link", "Join link"],
  replay_link_day1: ["Day 1 replay link"], replay_link_day2: ["Day 2 replay link"], join_link_day2: ["Day 2 join link"]
};

// ===================== one-time setup =====================

/** Run once: creates the Settings tab and the columns, switches on the timer. Sends nothing to registrants. */
function setupReminders() {
  setupTabs();                                   // adds "Emails sent" and "Unsubscribed" columns
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss.getSpreadsheetTimeZone() !== REMINDER_SETTINGS.TIME_ZONE) {
    console.log("Spreadsheet time zone changed from " + ss.getSpreadsheetTimeZone() + " to " + REMINDER_SETTINGS.TIME_ZONE);
    ss.setSpreadsheetTimeZone(REMINDER_SETTINGS.TIME_ZONE);
  }
  ensureSettingsTab();
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty("REMINDERS_START")) props.setProperty("REMINDERS_START", String(Date.now()));
  if (!props.getProperty("UNSUB_SECRET")) props.setProperty("UNSUB_SECRET", Utilities.getUuid() + Utilities.getUuid());
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "safetyEmailCheck") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("safetyEmailCheck").timeBased().everyMinutes(15).create();   // backup, in case an alarm is missed
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "monthlyReport") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("monthlyReport").timeBased().onMonthDay(1).atHour(9).inTimezone(REMINDER_SETTINGS.TIME_ZONE).create();
  scheduleNextEmail();
  console.log("Reminders are on. Fill in the Settings tab, then run showSchedule to check the send times.");
}

/** Run this any time (especially after editing the Settings tab): shows when each email goes out, and books the next alarm. Sends nothing. */
function showSchedule() {
  addNextBatches();
  var batches = readBatches();
  if (!batches.length) { console.log("No batch in the Settings tab has a Day 1 start yet."); return; }
  batches.forEach(function (b) {
    var people = batchRows(b);
    console.log("=== " + b.key + " batch: " + b.dates + "  (" + people.length + " registered so far) ===");
    console.log("Day 1 starts " + fmt(b.day1) + (b.day2 ? ", Day 2 starts " + fmt(b.day2) : ", Day 2 start MISSING"));
    scheduleItems().forEach(function (e) {
      if (e.anchor === "registration") { console.log(label(e) + ": 1 hour after each registration"); return; }
      var due = dueTime(b, e);
      if (!due) { console.log(label(e) + ": needs the Day 2 start"); return; }
      var state = isDone(b, e) ? "  [done]" : "";
      var missing = (e.needs || []).filter(function (k) { return !b[k]; });
      console.log(label(e) + ": " + fmt(due) + state + (missing.length ? "  (waiting for " + missing.join(", ") + ")" : "") +
                  "  – " + e.subject);
    });
  });
  scheduleNextEmail();                                   // (re)book the next alarm, e.g. after editing the Settings tab
  var next = PropertiesService.getScriptProperties().getProperty("NEXT_RUN");
  console.log("Next alarm: " + (next ? fmt(new Date(+next)) : "none"));
}

/** Sends every email (2–20) to ADMIN_EMAIL only, filled in with the first batch's details, so you can check them. */
function previewAllEmails() {
  var b = readBatches()[0] || { key: "sample", dates: "28th & 29th Oct 2026 (Wed–Thu)", time: "7:30 PM IST (India)",
    join_link: "https://example.com/join", replay_link_day1: "https://example.com/replay-1", replay_link_day2: "https://example.com/replay-2" };
  EMAILS.forEach(function (e) {
    var vars = varsFor(b, { firstName: "Hemant", email: REMINDER_SETTINGS.ADMIN_EMAIL }, e);
    var msg = buildEmail(e, vars);
    deliver(REMINDER_SETTINGS.ADMIN_EMAIL, "[Preview " + e.id + "] " + e.subject, msg.text, msg.html);
  });
  console.log("Sent " + EMAILS.length + " previews to " + REMINDER_SETTINGS.ADMIN_EMAIL);
}

// ===================== the timer =====================

function safetyEmailCheck() { runEmailSchedule(); }

/** Sends whatever is due now, then books the next alarm. */
function runEmailSchedule() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;                  // another run is busy; it will book the next alarm
  var started = Date.now(), outOfTime = false;
  var budget = function () { return Date.now() - started < 4.5 * 60 * 1000; };   // Google allows 6 min per run
  try {
    addNextBatches();
    var now = new Date();                                // emails first; the tidying-up jobs run after them (below)
    readBatches().forEach(function (b) {
      if (outOfTime) return;
      // ---- batch-wide emails ----
      scheduleItems().forEach(function (e) {
        if (!outOfTime && e.notIfPurchased && isDone(b, e) && catchUpUnticked(b, e, now, budget)) outOfTime = true;
        if (outOfTime || e.anchor === "registration" || isDone(b, e)) return;
        var due = dueTime(b, e);
        if (!due || due.getTime() > now.getTime() + 30 * 1000) return;           // not due yet
        var anchor = e.anchor === "day1" ? b.day1 : b.day2;
        if (e.minutes < 0 && now >= anchor) { markDone(b, e); notifyAdmin(label(e) + " skipped (too late)",
          label(e) + " (\"" + e.subject + "\") for the " + b.key + " batch was due " + fmt(due) +
          " but the session had already started, so it was not sent."); return; }
        if (e.minutes >= 0 && now.getTime() - due.getTime() > REMINDER_SETTINGS.LATE_LIMIT_HOURS * 3600e3) { markDone(b, e); return; }
        var missing = (e.needs || []).filter(function (k) { return !b[k]; });
        if (missing.length) { askForLinkOnce(b, e, missing); return; }
        var rows = batchRows(b);
        var people = rows.filter(function (r) {
          return r.ts && r.ts < due && !hasSent(r, e.id) && !(e.promo && r.unsub) && !(e.notIfPurchased && r.purchased);
        });
        if (e.notIfPurchased) rows.forEach(function (r) {                    // "17p" = skipped because Purchased was ticked
          if (r.ts && r.ts < due && r.purchased && !hasSent(r, e.id) && !hasSent(r, e.id + "p")) addSentMark(r, e.id + "p");
        });
        var res = e.whatsapp ? sendWhatsAppToPeople(b, e, people, budget) : sendToPeople(b, e, people, budget);
        if (res.stoppedEarly) outOfTime = true; else markDone(b, e);
        sendSummary(b, e, res);
      });
      // ---- email 2: 1 hour after each registration ----
      if (outOfTime) return;
      var start = +PropertiesService.getScriptProperties().getProperty("REMINDERS_START") || 0;
      EMAILS.filter(function (e) { return e.anchor === "registration"; }).forEach(function (e) {
        var due = [], skip = [];
        batchRows(b).forEach(function (r) {
          if (!r.ts || r.ts.getTime() < start || hasSent(r, e.id) || hasSent(r, e.id + "-") || hasSent(r, e.id + "✗")) return;
          var t = r.ts.getTime() + e.minutes * 60e3;
          if (t >= b.day1.getTime()) { skip.push(r); return; }                // would land after Day 1 starts
          if (t <= now.getTime() + 30 * 1000 && !(e.promo && r.unsub)) due.push(r);
        });
        skip.forEach(function (r) { addSentMark(r, e.id + "-"); });
        if (!due.length) return;
        var res = sendToPeople(b, e, due, budget);
        if (res.stoppedEarly) outOfTime = true;
        if (res.failed.length) sendSummary(b, e, res);                        // only tell you when something failed
      });
    });
    // ---- tidying-up jobs, after the emails so they can never hold them up; whatever doesn't fit runs next time ----
    [function () { refreshAdSpend(); },                  // ad spend of switched batches (hourly until final)
     function () { exportFinishedBatches(budget); },     // to SendMails, a day after the last email
     function () { refreshYellowRows(); },               // backup for the instant update when you tick a box
     function () { updateDailyLeads(); },                // the "Daily leads" tab
     function () { refreshLeadTypes(); }                 // Hot / Warm / Cold / Bought
    ].forEach(function (job) {
      if (!budget()) { outOfTime = true; return; }
      try { job(); } catch (err) { console.error(err); }
    });
  } catch (err) {
    var failed = true;
    reportRunError(err);
  } finally {
    lock.releaseLock();
  }
  if (!failed) PropertiesService.getScriptProperties().deleteProperty("RUN_FAILURES");
  try {
    scheduleNextEmail(failed ? new Date(Date.now() + 5 * 60e3)       // try again in 5 minutes
      : outOfTime ? new Date(Date.now() + 60e3) : null);
  } catch (err) { console.error("Could not book the next alarm: " + err); }   // the 15-minute check still runs
}

/**
 * Google's services sometimes fail for a moment ("Service Spreadsheets failed…", timeouts). Those are
 * retried and only reported if they happen 3 runs in a row. Any other error is reported straight away.
 */
function reportRunError(err) {
  var text = String(err && err.stack || err);
  var props = PropertiesService.getScriptProperties();
  var count = (+props.getProperty("RUN_FAILURES") || 0) + 1;
  props.setProperty("RUN_FAILURES", String(count));
  var temporary = /Service \w+ failed|timed out|Service error|temporarily unavailable|try again later|Address unavailable/i.test(text);
  if (temporary && count < 3) { console.warn("Temporary Google error, retrying in 5 minutes: " + text); return; }
  notifyAdmin("Reminder emails: something went wrong",
    (temporary ? "Google's services have failed " + count + " times in a row (it keeps retrying every few minutes):\n\n" : "") + text);
}

/** Books one alarm for the next email that is due (or `soon`, if given). */
function scheduleNextEmail(soon) {
  var now = Date.now(), next = soon ? soon.getTime() : Infinity;
  var start = +PropertiesService.getScriptProperties().getProperty("REMINDERS_START") || 0;
  readBatches().forEach(function (b) {
    scheduleItems().forEach(function (e) {
      if (e.anchor === "registration") {
        if (b.day1.getTime() <= now) return;
        batchRows(b).forEach(function (r) {
          if (!r.ts || r.ts.getTime() < start || hasSent(r, e.id) || hasSent(r, e.id + "-") || hasSent(r, e.id + "✗") || (e.promo && r.unsub)) return;
          var t2 = r.ts.getTime() + e.minutes * 60e3;
          if (t2 < b.day1.getTime()) next = Math.min(next, t2);
        });
        return;
      }
      if (isDone(b, e)) return;
      var due = dueTime(b, e);
      if (!due) return;
      var t = due.getTime();
      if (t < now) {                                    // overdue: waiting for a link, or just missed
        var waiting = (e.needs || []).some(function (k) { return !b[k]; });
        t = now + (waiting ? 30 : 1) * 60e3;
      }
      next = Math.min(next, t);
    });
  });
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "runEmailSchedule") ScriptApp.deleteTrigger(t);
  });
  var props = PropertiesService.getScriptProperties();
  if (next === Infinity) { props.deleteProperty("NEXT_RUN"); return; }
  next = Math.max(next, now + 60e3);                    // alarms must be in the future
  ScriptApp.newTrigger("runEmailSchedule").timeBased().at(new Date(next)).create();
  props.setProperty("NEXT_RUN", String(next));
}

/** Called after each new registration: books an earlier alarm if email 2 for this person comes first. */
function onNewRegistration(ts) {
  try {
    var e2 = EMAILS.filter(function (e) { return e.anchor === "registration"; })[0];
    if (!e2) return;
    var t = ts.getTime() + e2.minutes * 60e3;
    var next = +PropertiesService.getScriptProperties().getProperty("NEXT_RUN") || Infinity;
    var booked = ScriptApp.getProjectTriggers().some(function (tr) { return tr.getHandlerFunction() === "runEmailSchedule"; });
    if (t >= next && next > Date.now() && booked) return;   // an earlier alarm is booked; it will book this one
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(15000)) return;                   // the running job will book the next alarm
    try { scheduleNextEmail(); } finally { lock.releaseLock(); }
  } catch (err) { console.error("Could not book the next reminder: " + err); }
}

// ===================== sending =====================

function sendToPeople(b, e, people, budget) {
  var res = { sent: [], failed: [], stoppedEarly: false, startedAt: new Date() };
  for (var i = 0; i < people.length; i++) {
    if (!budget()) { res.stoppedEarly = true; break; }
    var r = people[i];
    if (MailApp.getRemainingDailyQuota() < 1) {
      res.failed.push({ r: r, why: "daily email limit reached" });
      continue;
    }
    try {
      var msg = buildEmail(e, varsFor(b, r, e));
      deliver(r.email, e.subject, msg.text, msg.html);
      addSentMark(r, e.id);
      res.sent.push(r);
    } catch (err) {
      res.failed.push({ r: r, why: String(err.message || err) });
      addSentMark(r, e.id + "✗");
    }
  }
  if (!REMINDER_SETTINGS.KEEP_COPIES_IN_SENT && res.sent.length) removeSentCopies(e.subject, res.startedAt, res.sent);
  return res;
}

/**
 * Purchased ticked by mistake: someone skipped for email 17–20 ("17p") whose tick is gone again gets that
 * email on the next check, if it's no more than LATE_LIMIT_HOURS (24) after its send time.
 * Returns true if it ran out of time.
 */
function catchUpUnticked(b, e, now, budget) {
  var due = dueTime(b, e);
  if (!due || now.getTime() - due.getTime() > REMINDER_SETTINGS.LATE_LIMIT_HOURS * 3600e3) return false;
  var people = batchRows(b).filter(function (r) {
    return hasSent(r, e.id + "p") && !r.purchased && !hasSent(r, e.id) && !(e.promo && r.unsub);
  });
  if (!people.length) return false;
  var res = sendToPeople(b, e, people, budget);
  notifyAdmin(label(e) + " sent after Purchased was unticked",
    label(e) + " (\"" + e.subject + "\") was skipped for these people because Purchased was ticked, and the tick " +
    "has since been removed, so it has now been sent:\n" + res.sent.map(function (r) { return "  ✓ " + r.name + " <" + r.email + ">"; }).join("\n") +
    (res.failed.length ? "\nNot sent:\n" + res.failed.map(function (f) { return "  ✗ " + f.r.name + ": " + f.why; }).join("\n") : ""));
  return res.stoppedEarly;
}

/**
 * Sends a WhatsApp reminder (its template(s), one after the other) to each person. People who replied STOP,
 * or have no phone number, are left out; someone registered twice gets it once.
 */
function sendWhatsAppToPeople(b, e, people, budget) {
  var res = { sent: [], failed: [], stoppedEarly: false }, stopped = whatsappOptOuts(), done = {};
  for (var i = 0; i < people.length; i++) {
    if (!budget()) { res.stoppedEarly = true; break; }
    var r = people[i], digits = String(r.phone || "").replace(/\D/g, "");
    if (!digits || stopped[digits]) continue;                     // no number, or replied STOP
    if (done[digits]) { addSentMark(r, e.id); continue; }          // same person, second registration
    var vars = varsFor(b, r, e), why = "";
    for (var j = 0; j < e.templates.length && !why; j++) {
      if (j) Utilities.sleep(1500);                                // keeps the messages in order
      var t = e.templates[j];
      var out = sendWhatsAppTemplate(r.phone, t.name, t.params.map(function (k) { return vars[k]; }));
      if (!out) why = "WhatsApp is not set up (token / phone number ID)";
      else if (!out.ok) why = "message " + (j + 1) + " (" + t.name + "): " + String(out.detail).slice(0, 200);
    }
    if (why) { addSentMark(r, e.id + "✗"); res.failed.push({ r: r, why: why }); }
    else { addSentMark(r, e.id); res.sent.push(r); done[digits] = true; }
  }
  return res;
}

/** Phone numbers (digits only) that replied STOP, from the "WhatsApp replies" tab. */
function whatsappOptOuts() {
  var out = {}, sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("WhatsApp replies");
  if (!sh || sh.getLastRow() < 2) return out;
  sh.getRange(1, 1, sh.getLastRow(), Math.max(sh.getLastColumn(), 1)).getValues().forEach(function (row) {
    if (!row.some(function (x) { return /^\s*stop\s*$/i.test(String(x)); })) return;
    row.forEach(function (x) { var d = String(x).replace(/\D/g, ""); if (d.length >= 8 && d.length <= 15) out[d] = true; });
  });
  return out;
}

/**
 * Run this once the 4 templates are approved: sends all four WhatsApp reminders to
 * WHATSAPP_TEST_NUMBER (in registrations.gs), with a sample name and the newest batch's join link.
 */
function testWhatsAppReminders() {
  var b = readBatches().sort(function (x, y) { return y.day1 - x.day1; })[0];
  var vars = { first_name: "Hemant", join_link: (b && b.join_link) || "https://example.com/join",
               time: (b && b.time) || "7:30 PM IST (India) / 6 PM GST (UAE)" };
  WHATSAPP_REMINDERS.forEach(function (e) {
    e.templates.forEach(function (t, j) {
      if (j) Utilities.sleep(1500);
      var out = sendWhatsAppTemplate(SETTINGS.WHATSAPP_TEST_NUMBER, t.name, t.params.map(function (k) { return vars[k]; }));
      console.log(e.id + " message " + (j + 1) + " (" + t.name + "): " + (!out ? "WhatsApp not set up" : out.ok ? "sent" : "NOT sent: " + out.detail));
    });
  });
}

/** Sends one email from the support@ address (same route as the confirmation email). */
function deliver(to, subject, plain, html) {
  var opts = { name: SETTINGS.FROM_NAME, replyTo: SETTINGS.REPLY_TO, htmlBody: html };
  var owner = String(Session.getEffectiveUser().getEmail() || "").toLowerCase();
  var from = String(SETTINGS.FROM_ADDRESS || "").toLowerCase();
  if (from && from !== owner && GmailApp.getAliases().map(function (a) { return a.toLowerCase(); }).indexOf(from) !== -1) {
    opts.from = SETTINGS.FROM_ADDRESS;
    GmailApp.sendEmail(to, subject, plain, opts);
  } else {
    MailApp.sendEmail(to, subject, plain, opts);
  }
}

/** Moves the copies of a reminder just sent out of the Sent folder (only threads with no replies). */
function removeSentCopies(subject, since, people) {
  try {
    var to = {};
    people.forEach(function (r) { to[r.email] = true; });
    var q = 'in:sent subject:"' + subject.replace(/"/g, "") + '" after:' + Math.floor(since.getTime() / 1000 - 60);
    GmailApp.search(q, 0, 500).forEach(function (th) {
      if (th.getMessageCount() !== 1) return;
      var m = th.getMessages()[0];
      var addr = (String(m.getTo()).match(/[^\s<>,]+@[^\s<>,]+/) || [""])[0].toLowerCase();
      if (to[addr]) th.moveToTrash();
    });
  } catch (err) { console.error("Could not tidy the Sent folder: " + err); }
}

function sendSummary(b, e, res) {
  if (!res.sent.length && !res.failed.length && res.stoppedEarly) return;   // ran out of time before anyone: nothing to report yet
  var lines = [label(e) + ": " + e.subject, "Batch: " + b.key + " (" + b.dates + ")", ""];
  lines.push("Sent to " + res.sent.length + (res.sent.length ? ":" : "."));
  res.sent.forEach(function (r) { lines.push("  ✓ " + r.name + " <" + r.email + ">"); });
  if (res.failed.length) {
    lines.push("", "NOT sent to " + res.failed.length + ":");
    res.failed.forEach(function (f) { lines.push("  ✗ " + f.r.name + " <" + f.r.email + ">: " + f.why); });
  }
  if (res.stoppedEarly) lines.push("", "(More people still to go: the rest are being sent in a minute.)");
  notifyAdmin(label(e) + " " + (res.failed.length ? "sent with " + res.failed.length + " failed" : "sent") +
              ": " + b.key + " batch (" + res.sent.length + " people)", lines.join("\n"));
}

function askForLinkOnce(b, e, missing) {
  var key = "ASKED|" + b.key + "|" + b.day1.getTime() + "|" + e.id;
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty(key)) return;
  props.setProperty(key, "1");
  var names = missing.map(function (k) {
    return k === "replay_link_day1" ? "Day 1 replay link" : k === "replay_link_day2" ? "Day 2 replay link" : "join link";
  });
  notifyAdmin("Add the " + names.join(" and ") + " – " + label(e) + " is waiting",
    label(e) + " (\"" + e.subject + "\") for the " + b.key + " batch is due now, but the " + names.join(" and ") +
    " is empty in the Settings tab.\n\nPaste the link into the Settings tab. It goes out automatically within 30 minutes.");
}

function notifyAdmin(subject, text) {
  try { MailApp.sendEmail(REMINDER_SETTINGS.ADMIN_EMAIL, "[Bootcamp emails] " + subject, text); }
  catch (err) { console.error("Could not notify: " + err); }
}

// ===================== building an email =====================

function varsFor(b, r, e) {
  var day2 = e && e.anchor === "day2" && b.join_link_day2;      // Day 2 reminders use the Day 2 join link when there is one
  return {
    first_name: r.firstName || r.name || "there", dates: b.dates, time: personTime(b, r),
    join_link: day2 ? b.join_link_day2 : b.join_link, replay_link_day1: b.replay_link_day1, replay_link_day2: b.replay_link_day2,
    booking_link: REMINDER_SETTINGS.BOOKING_LINK, email: r.email
  };
}

/**
 * The time shown to this person: the batch's time, except in a batch shown on both regions' pages (the weekend),
 * where each person gets the times of the page they registered on (worked out for this batch's Day 1).
 */
function personTime(b, r) {
  var t = (REMINDER_SETTINGS.BATCH_TYPES || {})[b.key];
  if (!t || t.region || !r || !r.time || !b.day1) return b.time;
  return batchTimeText(b.key, b.day1, regionOfTime(r.time)) || b.time;
}

/** Turns the simple format used in emails.gs into an HTML email and a plain-text version. */
function buildEmail(e, vars) {
  var body = e.body;
  if (e.promo) body += "\n\n---\n\nNot interested in these emails? [Click here to unsubscribe](" + unsubscribeUrl(vars.email) + ")";
  var fill = function (s) { return s.replace(/\{(\w+)\}/g, function (m, k) { return k in vars ? String(vars[k] || "") : m; }); };
  var inline = function (s) {
    var out = esc(s)
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (m, t, u) { return '<a href="' + u + '" style="color:#0A3A82;font-weight:bold">' + t + "</a>"; })
      .replace(/(^|[\s(])(https?:\/\/[^\s<]+)/g, function (m, pre, u) { return pre + '<a href="' + u + '" style="color:#0A3A82">' + u + "</a>"; })
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    return out;
  };
  var blocks = fill(body).split(/\n\s*\n/);
  var html = blocks.map(function (blk) {
    var lines = blk.split("\n").map(function (l) { return l.replace(/\s+$/, ""); }).filter(function (l) { return l.trim(); });
    if (!lines.length) return "";
    if (lines.length === 1 && /^-{3,}$/.test(lines[0])) return '<hr style="border:0;border-top:1px solid #E2E5EA;margin:18px 0">';
    if (lines.length > 1 && lines.every(function (l) { return /^\s*[-*] /.test(l); })) {
      return '<ul style="margin:0 0 14px;padding-left:22px">' + lines.map(function (l) {
        return '<li style="margin:0 0 6px">' + inline(l.replace(/^\s*[-*] /, "")) + "</li>";
      }).join("") + "</ul>";
    }
    return '<p style="margin:0 0 14px">' + lines.map(inline).join("<br>") + "</p>";
  }).join("");
  html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1B2432;max-width:580px">' + html + "</div>";
  var text = fill(body).replace(/\*\*(.+?)\*\*/g, "$1").replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1: $2");
  return { html: html, text: text };
}

// ===================== unsubscribe =====================

function unsubscribeUrl(email) {
  return REMINDER_SETTINGS.WEB_APP_URL + "?unsub=" + encodeURIComponent(email) + "&t=" + unsubToken(email);
}
function unsubToken(email) {
  var secret = PropertiesService.getScriptProperties().getProperty("UNSUB_SECRET") || "";
  var sig = Utilities.computeHmacSha256Signature(String(email).toLowerCase(), secret);
  return Utilities.base64EncodeWebSafe(sig).replace(/=+$/, "").slice(0, 22);
}

/** Opened from the unsubscribe link (doGet). Marks the person in every batch tab and tells you. */
function handleUnsubscribe(p) {
  var email = String(p.unsub || "").toLowerCase().trim();
  var page = function (title, msg) {
    return HtmlService.createHtmlOutput(
      '<div style="font-family:Arial,sans-serif;max-width:520px;margin:12vh auto;padding:0 20px;color:#1B2432">' +
      '<h2 style="color:#0B2551">' + title + "</h2><p>" + msg + "</p></div>").setTitle(title);
  };
  if (!email || p.t !== unsubToken(email)) return page("Link not valid", "This unsubscribe link isn’t valid. Please reply to any of our emails and we’ll take care of it.");
  var already = false, found = 0, names = [];
  Object.keys(SETTINGS.TABS).forEach(function (k) {
    var sh = getTab(SETTINGS.TABS[k]);
    var head = headings(sh), last = sh.getLastRow();
    var ce = head.indexOf("Email"), cu = head.indexOf("Unsubscribed"), cn = head.indexOf("First name");
    if (ce < 0 || cu < 0 || last < 2) return;
    var vals = sh.getRange(2, 1, last - 1, head.length).getValues();
    vals.forEach(function (v, i) {
      if (String(v[ce]).toLowerCase().trim() !== email) return;
      found++;
      if (cn >= 0 && names.indexOf(v[cn]) === -1) names.push(v[cn]);
      if (v[cu]) { already = true; return; }
      sh.getRange(i + 2, cu + 1).setValue(new Date());
    });
  });
  if (found && !already) {
    notifyAdmin("Unsubscribed: " + (names.join(", ") || email), (names.join(", ") || "Someone") + " <" + email + "> unsubscribed " +
      "from the promotional emails at " + fmt(new Date()) + ".\nThey still get the bootcamp reminders and replay links.");
  }
  return page("You’re unsubscribed", "You won’t get any more promotional emails from us. " +
    "If you’re registered for a bootcamp, you’ll still receive the session reminders and replay links.");
}

// ===================== reading the sheet =====================

function ensureSettingsTab() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(REMINDER_SETTINGS.SETTINGS_TAB);
  if (sh) return sh;
  sh = ss.insertSheet(REMINDER_SETTINGS.SETTINGS_TAB, 0);
  sh.appendRow(SETTINGS_HEADINGS);
  sh.getRange(1, 1, 1, SETTINGS_HEADINGS.length).setFontWeight("bold").setBackground("#004AAD").setFontColor("#ffffff");
  sh.setFrozenRows(1);
  sh.appendRow(["morning", SETTINGS.TABS.morning, "", "", "", "", "", "", ""]);
  sh.appendRow(["evening", SETTINGS.TABS.evening, "", "", "", "", "", "", ""]);
  sh.getRange(2, 5, 10, 2).setNumberFormat("dd mmm yyyy, hh:mm");
  sh.getRange(1, 3).setNote("Must match the dates on the landing page, word for word. Next week's row is added by itself.");
  sh.getRange(1, 5).setNote("Type like 28/10/2026 19:30 (India time). It then shows as 28 Oct 2026, 19:30.");
  sh.setColumnWidths(1, SETTINGS_HEADINGS.length, 190);
  return sh;
}

/**
 * The switch to 5 batches a week, done by itself once (the first time the script runs after pasting):
 * renames the two old tabs (SETTINGS.OLD_TAB_NAMES; their rows don't change), points their Settings rows at
 * the new names, creates the new tabs, and adds a Settings row for each batch in BATCH_TYPES that has none
 * (its first week, or a later one if that has already started). Join links of new rows are left for you to add.
 */
function ensureFiveBatches() {
  if (ensureFiveBatches.done) return;
  ensureFiveBatches.done = true;
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty("FIVE_BATCHES_READY")) return;
  var ss = SpreadsheetApp.getActiveSpreadsheet(), renamed = [];
  var old = SETTINGS.OLD_TAB_NAMES || {};
  Object.keys(old).forEach(function (from) {
    var t = ss.getSheetByName(from), clash = ss.getSheetByName(old[from]);
    if (t && clash && clash.getLastRow() <= 1) { ss.deleteSheet(clash); clash = null; }   // an empty one made too early
    if (t && !clash) { t.setName(old[from]); renamed.push(from + " → " + old[from]); }
  });
  var sh = ss.getSheetByName(REMINDER_SETTINGS.SETTINGS_TAB);
  if (!sh) return;                                                     // set up later by setupReminders
  var col = settingsColumns(sh), added = [];
  var last = sh.getLastRow(), vals = last > 1 ? sh.getRange(2, 1, last - 1, col.width).getValues() : [], have = {};
  vals.forEach(function (v, i) {
    var key = String(v[col.key]).trim(), tab = String(v[col.tab]).trim();
    if (key) have[key] = true;
    if (old[tab]) sh.getRange(i + 2, col.tab + 1).setValue(old[tab]);
  });
  Object.keys(SETTINGS.TABS).forEach(function (k) { getTab(SETTINGS.TABS[k]); });     // creates the new tabs
  var types = REMINDER_SETTINGS.BATCH_TYPES || {}, hours = REMINDER_SETTINGS.NEXT_BATCH_HOURS_BEFORE || 0;
  Object.keys(types).forEach(function (k) {
    if (have[k] || !types[k].first || !SETTINGS.TABS[k]) return;
    var day1 = toDate(types[k].first);
    if (!day1) return;
    while (Date.now() >= day1.getTime() - hours * 3600e3) day1 = new Date(day1.getTime() + 7 * 864e5);
    var day2 = new Date(day1.getTime() + 864e5), row = [];
    for (var c = 0; c < col.width; c++) row.push("");
    row[col.key] = k; row[col.tab] = SETTINGS.TABS[k]; row[col.dates] = bootcampDates(day1, day2);
    row[col.time] = batchTimeText(k, day1); row[col.day1] = day1; row[col.day2] = day2;
    sh.appendRow(row);
    sh.getRange(sh.getLastRow(), col.day1 + 1).setNumberFormat("dd mmm yyyy, hh:mm");
    sh.getRange(sh.getLastRow(), col.day2 + 1).setNumberFormat("dd mmm yyyy, hh:mm");
    added.push(types[k].name + ": " + row[col.dates]);
  });
  props.setProperty("FIVE_BATCHES_READY", String(Date.now()));
  notifyAdmin("5 batches a week: sheet ready",
    (renamed.length ? "Tabs renamed: " + renamed.join(", ") + ".\n\n" : "") +
    (added.length ? "New rows in the Settings tab:\n" + added.join("\n") + "\n\n" : "") +
    "Add the Day 1 and Day 2 join links (EasyWebinar) to the new Settings rows before the day before each batch's Day 1, " +
    "when the first reminder with the link goes out.");
}

/** Reads the Settings tab. Only rows with a Day 1 start count. */
function readBatches() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(REMINDER_SETTINGS.SETTINGS_TAB);
  if (!sh || sh.getLastRow() < 2) return [];
  ensureFiveBatches();
  var col = settingsColumns(sh);
  var vals = sh.getRange(2, 1, sh.getLastRow() - 1, col.width).getValues();
  return vals.map(function (v) {
    var get = function (f) { return col[f] == null ? "" : v[col[f]]; };
    var text = function (f) { var x = get(f); return String(x == null ? "" : x).trim(); };
    return {
      key: text("key"), tab: text("tab"), dates: text("dates"), time: text("time"),
      day1: toDate(get("day1")), day2: toDate(get("day2")), join_link: text("join_link"),
      replay_link_day1: text("replay_link_day1"), replay_link_day2: text("replay_link_day2"),
      join_link_day2: text("join_link_day2")      // empty = Day 2 uses the Day 1 join link too
    };
  }).filter(function (b) { return b.key && b.tab && b.dates && b.day1; });
}

/**
 * Where each Settings field is: { key: 0, tab: 1, ..., width: n } (0-based columns). A heading that's missing
 * (e.g. "Day 2 join link" on a tab from an earlier version) is added in the first empty column on the right.
 */
function settingsColumns(sh) {
  var norm = function (s) { return String(s).replace(/\(.*?\)/g, "").replace(/\s+/g, " ").trim().toLowerCase(); };
  var width = Math.max(sh.getLastColumn(), 1), heads = sh.getRange(1, 1, 1, width).getValues()[0].map(norm);
  var col = {};
  Object.keys(SETTINGS_FIELDS).forEach(function (f) {
    var names = SETTINGS_FIELDS[f].map(norm);
    for (var c = 0; c < heads.length; c++) if (heads[c] && names.indexOf(heads[c]) >= 0) { col[f] = c; return; }
    var free = heads.indexOf("");
    if (free < 0) { free = heads.length; heads.push(""); }
    heads[free] = names[0];
    sh.getRange(1, free + 1).setValue(SETTINGS_FIELDS[f][0]).setFontWeight("bold").setBackground("#004AAD").setFontColor("#ffffff");
    col[f] = free;
  });
  col.width = heads.length;
  return col;
}

/** The newest row of a batch (e.g. "evening"): the one new registrations belong to. */
function latestBatch(key) {
  return readBatches().filter(function (b) { return b.key === key; })
    .sort(function (a, b) { return b.day1 - a.day1; })[0];
}

/**
 * Next week's batch: 8 hours before a batch's Day 1 (NEXT_BATCH_HOURS_BEFORE), adds a row one week later
 * with the same time, join links, replay links and tab (EasyWebinar's links stay the same every week). The current batch keeps its own
 * row, so its people still get the rest of their emails. Rows are removed KEEP_OLD_BATCH_DAYS after Day 2.
 * Runs with every email check (every 15 minutes) and with every registration.
 */
function addNextBatches() {
  try { addNextBatchRows(); }      // never let this stop a registration, a payment or the emails
  catch (err) {
    var props = PropertiesService.getScriptProperties(), today = fmt(new Date()).slice(0, 15);
    if (props.getProperty("NEXT_BATCH_ERROR") === today) return;      // tell you at most once a day
    props.setProperty("NEXT_BATCH_ERROR", today);
    notifyAdmin("Could not add next week's batch", String(err && err.stack || err));
  }
}
function addNextBatchRows() {
  var hours = REMINDER_SETTINGS.NEXT_BATCH_HOURS_BEFORE;
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(REMINDER_SETTINGS.SETTINGS_TAB);
  if (!hours || !sh) return;
  var now = Date.now(), WEEK = 7 * 864e5, latest = {};
  readBatches().forEach(function (b) { if (!latest[b.key] || b.day1 > latest[b.key].day1) latest[b.key] = b; });
  Object.keys(latest).forEach(function (k) {
    var b = latest[k], shift = 0;
    while (now >= b.day1.getTime() + shift - hours * 3600e3) shift += WEEK;
    if (!shift) return;                                           // not time yet
    var day1 = new Date(b.day1.getTime() + shift);
    var day2 = new Date((b.day2 ? b.day2.getTime() : b.day1.getTime() + 864e5) + shift);
    var dates = bootcampDates(day1, day2);
    var time = batchTimeText(b.key, day1) || b.time;
    var leads = writeLeadSummary(b, { dates: dates, day1: day1 });  // the closing batch's lead count, then a line for the next one
    var col = settingsColumns(sh), row = [];
    for (var c = 0; c < col.width; c++) row.push("");
    var put = { key: b.key, tab: b.tab, dates: dates, time: time, day1: day1, day2: day2,
                join_link: b.join_link, join_link_day2: b.join_link_day2 || "",
                replay_link_day1: b.replay_link_day1 || "", replay_link_day2: b.replay_link_day2 || "" };
    Object.keys(put).forEach(function (f) { if (col[f] != null) row[col[f]] = put[f]; });
    sh.appendRow(row);
    sh.getRange(sh.getLastRow(), col.day1 + 1).setNumberFormat("dd mmm yyyy, hh:mm");
    sh.getRange(sh.getLastRow(), col.day2 + 1).setNumberFormat("dd mmm yyyy, hh:mm");
    latest[k] = { key: b.key, day1: day1 };
    var bname = ((REMINDER_SETTINGS.BATCH_TYPES || {})[b.key] || {}).name || b.key;
    notifyAdmin("Next " + bname + " batch added: " + dates,
      (leads ? leads + "\n\n" : "") +
      "The landing page now offers " + dates + " (" + time + ") for " + bname + ", and the Settings tab has a new row for it.\n\n" +
      "The join link" + (b.join_link_day2 ? "s were" : " was") + " copied from the previous batch (" + (b.join_link || "none") +
      (b.join_link_day2 ? "; Day 2: " + b.join_link_day2 : "") + "). If this batch has a different link, " +
      "change it in the new row before " + fmt(new Date(day1.getTime() - 24 * 3600e3)) + ", when the first reminder with the link goes out.\n" +
      (b.replay_link_day1 || b.replay_link_day2 ? "The replay links were copied too." : "Add the replay links to the new row after each session.") +
      "\n\nThe previous batch (" + b.dates + ") keeps its own row until its emails are done.");
  });
  addMissingNextLines(latest);                                    // once: the line for batches switched before it existed
  // lead count for any earlier batch that doesn't have one yet (e.g. one that switched before this was added)
  readBatches().forEach(function (b) {
    if (latest[b.key] && b.day1.getTime() !== latest[b.key].day1.getTime()) writeLeadSummary(b);
  });
  // tidy up: remove rows whose bootcamp ended more than KEEP_OLD_BATCH_DAYS ago (never the newest row of a batch)
  var last = sh.getLastRow();
  if (last < 2) return;
  var sc = settingsColumns(sh);
  var vals = sh.getRange(2, 1, last - 1, sc.width).getValues();
  for (var i = vals.length - 1; i >= 0; i--) {
    var key = String(vals[i][sc.key]).trim(), d1 = toDate(vals[i][sc.day1]), d2 = toDate(vals[i][sc.day2]);
    var t = d1 && d1.getTime() > now ? batchTimeText(key, d1) : "";     // upcoming batches: keep the time text current
    if (t && t !== String(vals[i][sc.time]).trim()) sh.getRange(i + 2, sc.time + 1).setValue(t);
    if (!key || !d1 || !d2 || !latest[key] || d1.getTime() === latest[key].day1.getTime()) continue;
    if (now - d2.getTime() > REMINDER_SETTINGS.KEEP_OLD_BATCH_DAYS * 864e5) {
      sh.deleteRow(i + 2);
      var props = PropertiesService.getScriptProperties(), prefix = "DONE|" + key + "|" + d1.getTime() + "|";
      props.getKeys().forEach(function (p) { if (p.indexOf(prefix) === 0) props.deleteProperty(p); });
      props.deleteProperty("LEADS|" + key + "|" + d1.getTime());
    }
  }
}

/**
 * Adds a highlighted row at the bottom of the batch's registrations tab, once per batch (at the weekly switch).
 * Its first cell lists the leads by country, and the purchases and attendees (kept up to date, see refreshYellowRows).
 * With next ({ dates, day1 }): a blue line just below it, "Next bootcamp: 30th & 31st Dec 2026 (Wed–Thu), 7:30 PM IST",
 * so a batch nobody registers for still shows up in the tab (its people's rows go below that line).
 * Returns the text ("" if already done).
 */
function writeLeadSummary(b, next) {
  var props = PropertiesService.getScriptProperties(), done = "LEADS|" + b.key + "|" + b.day1.getTime();
  if (props.getProperty(done)) return "";
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(b.tab);
  if (!sh) return "";
  props.setProperty(done, "1");
  try { updateAdSpend(b, true); } catch (err) { console.error(err); }
  var text = yellowText(b.dates, batchStats(sh, b.dates), b.tab);
  var row = writeRow(sh, [text]);
  sh.getRange(row, 1, 1, Math.max(headings(sh).length, 1)).setFontWeight("bold").setBackground("#FFF2B3");
  sh.getRange(row, 1).setWrapStrategy(SpreadsheetApp.WrapStrategy.OVERFLOW);   // one item per line
  try { row = moveLaterRowsBelow(sh, row, b); } catch (err) { console.error(err); }   // people moved to a later batch
  if (next) try { writeNextBatchLine(sh, row, next); } catch (err) { console.error(err); }
  prepareTrackingColumns(sh);
  var ad = savedAdSpend(b.tab, b.dates);
  if (ad && ad.other) text += "\n\nAd spend not matched to a bootcamp (" + ad.since + " to " + ad.until + "): " +
    money(ad.other, ad.currency) + " – " + ad.otherNames.join(", ") + ". To count it, add a word from its name to AD_CAMPAIGNS in reminders.gs.";
  return text;
}

function nextBatchLine(next) {                     // "Next bootcamp: 30th & 31st Dec 2026 (Wed–Thu), 7:30 PM IST"
  var t = Utilities.formatDate(next.day1, REMINDER_SETTINGS.TIME_ZONE, "h:mm a").replace(":00", "");
  return "Next bootcamp: " + next.dates + ", " + t + " IST";
}
function tidyNextLines() {                         // a blue line with anything after its first cell (e.g. FALSE): clear it
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SETTINGS.TABS).forEach(function (k) {
    var sh = ss.getSheetByName(SETTINGS.TABS[k]);
    if (!sh || sh.getLastRow() < 2) return;
    var width = Math.max(headings(sh).length, 1);
    sh.getRange(1, 1, sh.getLastRow(), 1).getValues().forEach(function (v, i) {
      if (!/^Next bootcamp/.test(String(v[0])) || width < 2) return;
      var rest = sh.getRange(i + 1, 2, 1, width - 1);
      if (rest.getValues()[0].every(function (x) { return x === ""; })) return;
      rest.clearDataValidations();
      rest.setValues([rest.getValues()[0].map(function () { return ""; })]);
    });
  });
}
function addMissingNextLines(latest) {
  try { tidyNextLines(); } catch (err) { console.error(err); }
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty("NEXT_LINES_READY")) return;
  props.setProperty("NEXT_LINES_READY", "1");
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(latest).forEach(function (k) {
    var b = readBatches().filter(function (x) { return x.key === k && x.day1.getTime() === latest[k].day1.getTime(); })[0];
    var sh = b && ss.getSheetByName(b.tab);
    if (!sh || sh.getLastRow() < 2) return;
    var vals = sh.getRange(1, 1, sh.getLastRow(), 1).getValues(), yellow = 0;
    vals.forEach(function (v, i) { if (/^Leads for /.test(String(v[0]))) yellow = i + 1; });
    if (!yellow || /^Next bootcamp/.test(String((vals[yellow] || [""])[0]))) return;
    writeNextBatchLine(sh, yellow, { dates: b.dates, day1: b.day1 });
  });
}
function writeNextBatchLine(sh, yellow, next) {    // just below the yellow row, above the next batch's people
  var lock = LockService.getUserLock(), mine = !lock.hasLock();
  if (mine) lock.waitLock(120000);
  try {
    sh.insertRowBefore(yellow + 1);
    var width = Math.max(headings(sh).length, 1);
    sh.getRange(yellow + 1, 1, 1, width).clearDataValidations();     // no tick boxes on this line (Sheets copies them in)
    var line = [nextBatchLine(next)];
    for (var c = 1; c < width; c++) line.push("");                   // and no FALSE left behind from them
    sh.getRange(yellow + 1, 1, 1, width).setValues([line]);
    sh.getRange(yellow + 1, 1, 1, width).setFontWeight("bold").setBackground("#CFE2F3").setFontColor("#0B3D91");
    sh.getRange(yellow + 1, 1).setWrapStrategy(SpreadsheetApp.WrapStrategy.OVERFLOW);
  } finally { if (mine) lock.releaseLock(); }
}

/**
 * Someone moved to a batch nobody had registered for yet sits among the closing batch's rows. When that batch's
 * yellow row is added, move such rows (from a later batch, between the previous yellow row and this one) to just
 * below it, in the same order, so they start their own batch's section. Returns the yellow row's new number.
 */
function moveLaterRowsBelow(sh, yellow, b) {
  var earlier = {};                                                  // this batch and earlier ones stay put
  readBatches().forEach(function (x) { if (x.day1 <= b.day1) earlier[normDates(x.dates)] = true; });
  earlier[normDates(b.dates)] = true;
  var head = headings(sh), cDates = head.indexOf("Bootcamp dates"), cEmail = head.indexOf("Email");
  if (cDates < 0 || yellow < 3) return yellow;
  var vals = sh.getRange(2, 1, yellow - 2, head.length).getValues(), start = 0, rows = [];
  vals.forEach(function (v, i) { if (/^Leads for /.test(String(v[0]))) start = i + 1; });   // after the previous yellow row
  for (var i = start; i < vals.length; i++) {
    var d = normDates(vals[i][cDates]);
    if (d && !earlier[d] && (cEmail < 0 || String(vals[i][cEmail]).trim())) rows.push(i + 2);
  }
  for (var j = rows.length - 1; j >= 0; j--) {                      // bottom one first keeps their order
    sh.moveRows(sh.getRange(rows[j] + ":" + rows[j]), yellow + 1);
    yellow--;
  }
  return yellow;
}

/**
 * Counts for one batch in a registrations tab. Each email counts once; unfinished payments don't count.
 * A tick on any of a person's rows counts for them.
 */
function batchStats(sh, dates) {
  var head = headings(sh), col = function (h) { return head.indexOf(h); };
  var c = { dates: col("Bootcamp dates"), email: col("Email"), country: col("Country"), phone: col("Phone"),
            status: col("Status"), bought: col("Purchased"), att: col("Attendance at time of sales pitch"), page: col("Page") };
  var vals = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues() : [];
  var people = {}, order = [];
  var ticked = function (v, i) { return i >= 0 && (v[i] === true || /^(true|yes|y)$/i.test(String(v[i]).trim())); };
  vals.forEach(function (v) {
    if (normDates(v[c.dates]) !== normDates(dates)) return;
    var email = String(v[c.email]).trim().toLowerCase();
    if (!email || /payment pending/i.test(String(v[c.status]))) return;
    if (!people[email]) {
      var country = c.country >= 0 && String(v[c.country]).trim() || countryFromPhone(c.phone >= 0 ? v[c.phone] : "");
      people[email] = { country: SHORT_COUNTRY[country] || country, bought: false, att: false,
                        organic: c.page >= 0 && NOT_FROM_ADS.test(String(v[c.page]).trim()) };
      order.push(email);
    }
    if (ticked(v, c.bought)) people[email].bought = true;
    if (ticked(v, c.att)) people[email].att = true;
  });
  var tally = function (pick) {
    var by = {}, n = 0;
    order.forEach(function (e) { var p = people[e]; if (pick(p)) { n++; by[p.country] = (by[p.country] || 0) + 1; } });
    var list = Object.keys(by).sort(function (x, y) { return by[y] - by[x] || (x < y ? -1 : 1); })
      .map(function (k) { return k + ": " + by[k]; });
    return { n: n, list: list };
  };
  return { leads: tally(function () { return true; }), bought: tally(function (p) { return p.bought; }),
           att: tally(function (p) { return p.att; }), organic: tally(function (p) { return p.organic; }) };
}

/** The yellow row's text, one item per line. */
function yellowText(dates, st, tab) {
  var lines = ["Leads for " + dates + ": " + st.leads.n].concat(st.leads.list);
  if (st.organic && st.organic.n) lines.push("From Instagram: " + st.organic.n);
  lines.push("No. of purchases: " + st.bought.n);
  if (st.bought.n) lines.push("Purchases from: " + st.bought.list.join(", "));
  lines.push("No. of attendees at sales pitch: " + st.att.n);
  if (st.att.n) lines.push("Attendees from: " + st.att.list.join(", "));
  var ad = batchAdSpend(tab, dates);
  if (ad) {
    lines.push("Ad spend" + (ad.since ? " " + shortRange(ad.since, ad.until) : "") + ": " + money(ad.spend, ad.currency) +
               (ad.final ? "" : " (so far)"));
    var adLeads = st.leads.n - (st.organic ? st.organic.n : 0);           // Instagram sign-ups didn't cost ad money
    if (adLeads) lines.push("Cost per lead: " + money(ad.spend / adLeads, ad.currency));
  }
  return lines.join("\n");
}

// ===================== Meta ad spend per bootcamp =====================
// A batch's spend = its campaigns (AD_CAMPAIGNS) over the 7 days before its Day 1: after each weekly switch
// the ads already bring people to the next dates. Read from Meta at the switch and then hourly until a day
// after Day 1, when the figure is final. Saved in Script Properties, so ticking boxes never calls Meta.

/** "2026-10-28", "2026-11-03" → "28 Oct–3 Nov"; same month → "2–8 Nov". */
function shortRange(since, until) {
  var M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var a = String(since).split("-"), b = String(until).split("-");
  var from = +a[2] + (a[1] === b[1] ? "" : " " + M[+a[1] - 1]);
  return from + "–" + (+b[2]) + " " + M[+b[1] - 1];
}

function adSpendKey(tab, dates) {
  var key = "";
  Object.keys(SETTINGS.TABS).forEach(function (k) { if (SETTINGS.TABS[k] === tab) key = k; });
  return "ADSPEND|" + key + "|" + normDates(dates);
}

/** What was read from Meta for this batch (or, for a batch from before 5 batches a week, its saved total). */
function savedAdSpend(tab, dates) {
  var props = PropertiesService.getScriptProperties();
  var v = props.getProperty(adSpendKey(tab, dates)) || props.getProperty("ADSPEND|" + normDates(dates));
  return v ? JSON.parse(v) : null;
}

/**
 * This batch's ad spend: each region's spend over the 7 days before its Day 1, times the share of that region's
 * leads (registered in those 7 days, any batch) who chose this batch. { spend, currency, since, until, final, other }
 */
function batchAdSpend(tab, dates) {
  var ad = savedAdSpend(tab, dates);
  if (!ad || !ad.byRegion) return ad;                               // older batches: one total, as it was
  var counts = regionLeadCounts(ad.since, ad.until), spend = 0, me = tab + "|" + normDates(dates);
  Object.keys(ad.byRegion).forEach(function (reg) {
    var c = counts[reg];
    if (c && c.total) spend += ad.byRegion[reg] * (c.by[me] || 0) / c.total;
  });
  return { spend: spend, currency: ad.currency, since: ad.since, until: ad.until, final: ad.final, other: ad.other, otherNames: ad.otherNames };
}

/**
 * Leads (each email once per batch, unfinished payments left out) registered from `since` to `until` (dates, India
 * time, inclusive), per region: { morning: { total, by: { "tab|dates": n } }, evening: {...} }. A batch's region
 * comes from BATCH_TYPES; weekend leads by the page they registered on.
 */
var NOT_FROM_ADS = /^instagram$/i;   // "Page" values of sign-ups that don't come from ads (left out of the ad spend shares)
function regionLeadCounts(since, until) {
  var memo = regionLeadCounts.memo || (regionLeadCounts.memo = {}), id = since + "|" + until;
  if (memo[id] && Date.now() - memo[id].at < 60e3) return memo[id].counts;     // one read per run is enough
  var tz = REMINDER_SETTINGS.TIME_ZONE;
  var from = Utilities.parseDate(since + " 00:00", tz, "yyyy-MM-dd HH:mm").getTime();
  var to = Utilities.parseDate(until + " 00:00", tz, "yyyy-MM-dd HH:mm").getTime() + 864e5;
  var out = {}, seen = {}, ss = SpreadsheetApp.getActiveSpreadsheet(), types = REMINDER_SETTINGS.BATCH_TYPES || {};
  Object.keys(SETTINGS.TABS).forEach(function (k) {
    var sh = ss.getSheetByName(SETTINGS.TABS[k]);
    if (!sh || sh.getLastRow() < 2) return;
    var head = headings(sh), c = function (h) { return head.indexOf(h); };
    var cd = c("Bootcamp dates"), ct = c("Timestamp"), ce = c("Email"), cs = c("Status"), cTime = c("Bootcamp time"), cp = c("Page");
    sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues().forEach(function (v) {
      var ts = v[ct] instanceof Date ? v[ct].getTime() : 0, email = String(v[ce]).trim().toLowerCase();
      if (!ts || ts < from || ts >= to || !email || /payment pending/i.test(String(v[cs]))) return;
      if (cp >= 0 && NOT_FROM_ADS.test(String(v[cp]))) return;              // e.g. the Instagram page: no ad spend
      var me = sh.getName() + "|" + normDates(v[cd]);
      if (seen[me + "|" + email]) return;
      seen[me + "|" + email] = true;
      var reg = (types[k] && types[k].region) || regionOfTime(cTime >= 0 ? v[cTime] : "");
      if (reg === "india") reg = "evening";                                  // India Paid ads are evening-region ads
      var o = out[reg] || (out[reg] = { total: 0, by: {} });
      o.total++; o.by[me] = (o.by[me] || 0) + 1;
    });
  });
  memo[id] = { at: Date.now(), counts: out };
  return out;
}

/** Reads the batch's ad spend per region from Meta (unless it's final, or was read in the last hour and `force` isn't set). */
function updateAdSpend(b, force) {
  var props = PropertiesService.getScriptProperties(), key = adSpendKey(b.tab, b.dates);
  var oldV = props.getProperty(key), old = oldV ? JSON.parse(oldV) : null, now = Date.now();
  if (old && (old.final || (!force && now - old.at < 3600e3))) return old;
  var tz = REMINDER_SETTINGS.TIME_ZONE;
  var since = Utilities.formatDate(new Date(b.day1.getTime() - 7 * 864e5), tz, "yyyy-MM-dd");
  var until = Utilities.formatDate(new Date(b.day1.getTime() - 864e5), tz, "yyyy-MM-dd");
  var res = metaCampaignSpend(since, until);
  if (res.error) return old;                                       // not connected, or Meta failed: try again later
  var all = REMINDER_SETTINGS.AD_CAMPAIGNS || {};
  var has = function (name, list) { return list.some(function (w) { return name.toLowerCase().indexOf(String(w).toLowerCase()) !== -1; }); };
  var out = { byRegion: {}, currency: res.currency, other: 0, otherNames: [], since: since, until: until, at: now,
              final: now > b.day1.getTime() + 864e5 };
  Object.keys(all).forEach(function (reg) { out.byRegion[reg] = 0; });
  res.campaigns.forEach(function (c) {
    var reg = Object.keys(all).filter(function (k) { return has(c.name, all[k]); })[0];
    if (reg) out.byRegion[reg] += c.spend;
    else if (c.spend > 0) { out.other += c.spend; out.otherNames.push(c.name); }
  });
  // Meta outages can answer "no spend" instead of an error. Spend for past days never goes down, so a reading
  // lower than the saved one is ignored (and never locked as final): keep the last good figure, try again in an hour.
  var total = function (a) {
    if (!a) return 0;
    if (!a.byRegion) return +a.spend || 0;
    return Object.keys(a.byRegion).reduce(function (s, r) { return s + (+a.byRegion[r] || 0); }, 0) + (+a.other || 0);
  };
  if (old && old.byRegion && total(out) < total(old)) {
    old.at = now;
    props.setProperty(key, JSON.stringify(old));
    return old;
  }
  if (!total(out)) out.final = false;                              // never lock a zero reading
  props.setProperty(key, JSON.stringify(out));
  return out;
}

/** Keeps the ad spend of batches that have switched up to date (hourly, until final). */
function refreshAdSpend() {
  var latest = {}, batches = readBatches();
  batches.forEach(function (b) { if (!latest[b.key] || b.day1 > latest[b.key].day1) latest[b.key] = b; });
  batches.forEach(function (b) { if (b !== latest[b.key]) updateAdSpend(b, false); });
}

// ===================== SendMails (a day after the last email) =====================

/** Hours after Day 2 starts when a batch goes to SendMails: its last email + 24 hours. */
function exportHoursAfterDay2() {
  var last = 0;
  EMAILS.forEach(function (e) { if (e.anchor === "day2") last = Math.max(last, e.minutes); });
  return last / 60 + 24;
}

/** When a batch goes to SendMails: its last email + 24 hours, but not before SENDMAILS_NOT_BEFORE_HOUR (India time). */
function exportTime(b) {
  var t = b.day2.getTime() + exportHoursAfterDay2() * 3600e3, tz = REMINDER_SETTINGS.TIME_ZONE;
  var hour = +Utilities.formatDate(new Date(t), tz, "H") + Utilities.formatDate(new Date(t), tz, "m") / 60;
  var min = REMINDER_SETTINGS.SENDMAILS_NOT_BEFORE_HOUR || 0;
  return hour < min ? t + (min - hour) * 3600e3 : t;
}

/** Adds each finished batch's people to the SendMails list once (unsubscribed and Purchased left out). */
function exportFinishedBatches(budget) {
  var list = REMINDER_SETTINGS.SENDMAILS_LIST, props = PropertiesService.getScriptProperties();
  if (!list) return;
  var now = Date.now();
  readBatches().forEach(function (b) {
    if (!b.day2 || now < exportTime(b)) return;
    var key = "SENDMAILS|" + b.key + "|" + b.day1.getTime();
    if (props.getProperty(key)) return;
    if (!props.getProperty("SENDMAILS_TOKEN")) {                       // not connected: say so once per batch
      props.setProperty(key, "not connected");
      notifyAdmin("SendMails: " + b.key + " batch not added (not connected)",
        "The " + b.dates + " batch is due to go to your " + list + " list, but SendMails isn't connected yet.\n" +
        "Use Bootcamp → Connect SendMails in the sheet, then Bootcamp → Send a batch to SendMails to send this batch.");
      return;
    }
    var res = sendBatchToSendMails(b, budget);
    if (res.error) {                                                   // e.g. Meta-style outage: tell once, retry later
      if (props.getProperty(key + "|ERR") !== res.error) {
        props.setProperty(key + "|ERR", res.error);
        notifyAdmin("SendMails: couldn't add the " + b.key + " batch", "Batch " + b.dates + ": " + res.error + "\nIt will try again at the next check.");
      }
      return;
    }
    if (!res.stoppedEarly) props.setProperty(key, String(now));
    sendMailsSummary(b, res);
  });
}

/** Adds the batch's people (except unsubscribed / Purchased / already done) to the list. */
function sendBatchToSendMails(b, budget) {
  var uid = sendMailsListUid();
  if (uid.error) return uid;
  var res = { added: [], already: [], failed: [], left: 0, stoppedEarly: false }, done = {};
  batchRows(b).forEach(function (r) {
    if (r.unsub || r.purchased) { res.left++; return; }
    if (hasSent(r, "TL") || done[r.email]) { if (!hasSent(r, "TL")) addSentMark(r, "TL"); return; }
    if (res.stoppedEarly || (budget && !budget())) { res.stoppedEarly = true; return; }
    var out = sendMailsAdd(uid.uid, r.email, r.firstName);
    done[r.email] = true;
    if (out.ok) { res.added.push(r); addSentMark(r, "TL"); }
    else if (out.already) { res.already.push(r); addSentMark(r, "TL"); }
    else res.failed.push({ r: r, why: out.detail });
  });
  return res;
}

function sendMailsSummary(b, res) {
  var list = REMINDER_SETTINGS.SENDMAILS_LIST;
  var lines = ["Batch: " + b.key + " (" + b.dates + ")", "",
    "Added to " + list + ": " + res.added.length, "Already in " + list + " (skipped): " + res.already.length,
    "Left out (unsubscribed or Purchased): " + res.left];
  res.added.forEach(function (r) { lines.push("  ✓ " + r.name + " <" + r.email + ">"); });
  if (res.failed.length) {
    lines.push("", "NOT added: " + res.failed.length);
    res.failed.forEach(function (f) { lines.push("  ✗ " + f.r.name + " <" + f.r.email + ">: " + String(f.why).slice(0, 200)); });
  }
  if (res.stoppedEarly) lines.push("", "(More to go: the rest are added at the next check.)");
  notifyAdmin("SendMails: " + res.added.length + " added to " + list + " (" + b.key + " batch)", lines.join("\n"));
}

/** The uid of SENDMAILS_LIST, looked up by name. */
function sendMailsListUid() {
  var res = sendMailsCall("get", "/lists");
  if (!res.ok) return { error: "couldn't read your lists: " + res.detail };
  var lists = Array.isArray(res.body) ? res.body : (res.body && (res.body.data || res.body.lists)) || [];
  var want = String(REMINDER_SETTINGS.SENDMAILS_LIST).trim().toLowerCase();
  var hit = lists.filter(function (l) { return String(l.name || "").trim().toLowerCase() === want; })[0];
  return hit ? { uid: hit.uid, name: hit.name } : { error: "no list called \"" + REMINDER_SETTINGS.SENDMAILS_LIST + "\" in SendMails" };
}

/** Adds one subscriber; skips someone already in the list. */
function sendMailsAdd(listUid, email, firstName) {
  var found = sendMailsCall("get", "/subscribers/email/" + encodeURIComponent(email));
  if (found.ok) {
    var subs = Array.isArray(found.body) ? found.body : (found.body && (found.body.subscribers || found.body.data)) || [];
    if (subs.some(function (s) { return s.list_uid === listUid || (s.mail_list && s.mail_list.uid === listUid); })) return { already: true };
  }
  var res = sendMailsCall("post", "/subscribers", { list_uid: listUid, EMAIL: email, FIRST_NAME: firstName || "" });
  if (res.ok) return { ok: true };
  if (/already|exist|taken|duplicate/i.test(res.detail)) return { already: true };
  return { ok: false, detail: res.detail };
}

function sendMailsCall(method, path, params) {
  var token = PropertiesService.getScriptProperties().getProperty("SENDMAILS_TOKEN");
  if (!token) return { ok: false, detail: "not connected" };
  var q = { api_token: token };
  Object.keys(params || {}).forEach(function (k) { q[k] = params[k]; });
  var qs = Object.keys(q).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(q[k]); }).join("&");
  try {
    var res = UrlFetchApp.fetch(REMINDER_SETTINGS.SENDMAILS_URL + path + (method === "get" ? "?" + qs : ""), {
      method: method, muteHttpExceptions: true, payload: method === "get" ? undefined : qs,
      contentType: method === "get" ? undefined : "application/x-www-form-urlencoded", headers: { Accept: "application/json" }
    });
    var text = res.getContentText(), body = null;
    try { body = JSON.parse(text); } catch (e) {}
    var code = res.getResponseCode();
    var ok = code >= 200 && code < 300 && !(body && (body.status === 0 || body.status === "error"));
    return { ok: ok, body: body, detail: ok ? "" : code + " " + String(body && (body.message || body.error) || text).slice(0, 300) +
      (body && body.errors ? " " + JSON.stringify(body.errors).slice(0, 200) : "") };
  } catch (err) { return { ok: false, detail: String(err) }; }
}

/** Bootcamp → Connect SendMails: saves the API token (Script Properties) and checks it can see the list. */
function connectSendMails() {
  var ui = SpreadsheetApp.getUi(), props = PropertiesService.getScriptProperties();
  var t = ui.prompt("Connect SendMails", "Paste your SendMails API token (Campaign API page in SendMails):", ui.ButtonSet.OK_CANCEL);
  if (t.getSelectedButton() !== ui.Button.OK || !t.getResponseText().trim()) return;
  props.setProperty("SENDMAILS_TOKEN", t.getResponseText().trim());
  var uid = sendMailsListUid();
  if (uid.error) { ui.alert("Saved, but: " + uid.error + ".\n\nCheck the token and the list name (SENDMAILS_LIST in reminders.gs), then run this again."); return; }
  ui.alert("Connected ✓\n\nFound your list \"" + uid.name + "\". Each batch's people are added to it a day after their last email.");
}

/** Bootcamp → Send a batch to SendMails: sends a batch from the Settings tab now (people already added are skipped). */
function sendBatchToSendMailsNow() {
  var ui = SpreadsheetApp.getUi(), batches = readBatches().filter(function (b) { return b.day1.getTime() < Date.now(); });
  if (!batches.length) { ui.alert("No batch in the Settings tab has started yet."); return; }
  var list = batches.map(function (b, i) { return (i + 1) + ")  " + b.key + ": " + b.dates; }).join("\n");
  var ans = ui.prompt("Send a batch to SendMails", list + "\n\nType the number of the batch:", ui.ButtonSet.OK_CANCEL);
  if (ans.getSelectedButton() !== ui.Button.OK) return;
  var b = batches[+ans.getResponseText().trim() - 1];
  if (!b) { ui.alert("That's not one of the numbers in the list. Nothing was sent."); return; }
  var res = sendBatchToSendMails(b, null);
  if (res.error) { ui.alert("Couldn't send: " + res.error); return; }
  PropertiesService.getScriptProperties().setProperty("SENDMAILS|" + b.key + "|" + b.day1.getTime(), String(Date.now()));
  sendMailsSummary(b, res);
  ui.alert("Done: " + res.added.length + " added, " + res.already.length + " already in the list, " + res.left +
    " left out (unsubscribed or Purchased)" + (res.failed.length ? ", " + res.failed.length + " failed (see the summary email)" : "") + ".");
}

/** Adds a "Bootcamp" menu to the sheet (runs by itself when the sheet is opened). */
function onOpen() {
  SpreadsheetApp.getUi().createMenu("Bootcamp")
    .addItem("Move to another batch", "moveToAnotherBatch")
    .addItem("Connect Meta ads (token)", "connectMetaAds")
    .addItem("Send a batch to SendMails", "sendBatchToSendMailsNow")
    .addItem("Connect SendMails (API token)", "connectSendMails")
    .addToUi();
}

/**
 * Bootcamp → Move to another batch: click any cell in a person's row (in one of the batch tabs) first.
 * Lists the next 3 weeks of every batch; the person's row gets the new dates and time (and moves to the other
 * tab if needed), "Emails sent" is reset to "1, 2" so they get the new batch's emails, Comments notes the move,
 * and a new confirmation email and WhatsApp go out with the new dates.
 */
function moveToAnotherBatch() {
  var ui = SpreadsheetApp.getUi(), ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getActiveSheet();
  var tabs = Object.keys(SETTINGS.TABS).map(function (k) { return SETTINGS.TABS[k]; });
  var row = ss.getActiveRange() ? ss.getActiveRange().getRow() : 0;
  if (tabs.indexOf(sh.getName()) === -1 || row < 2) {
    ui.alert("Click a cell in the person's row in one of the batch tabs (" + tabs.join(", ") + ") first, then choose Bootcamp → Move to another batch.");
    return;
  }
  var head = headings(sh), vals = sh.getRange(row, 1, 1, head.length).getValues()[0];
  var get = function (h) { var i = head.indexOf(h); return i >= 0 ? vals[i] : ""; };
  var name = String(get("First name")).trim(), email = String(get("Email")).trim(), from = String(get("Bootcamp dates")).trim();
  if (!email || /^Leads for /.test(String(vals[0]))) { ui.alert("Row " + row + " isn't a registration. Click a cell in the person's row."); return; }

  var options = upcomingBatches();
  if (!options.length) { ui.alert("No upcoming batches found in the Settings tab."); return; }
  var types = REMINDER_SETTINGS.BATCH_TYPES || {};
  var list = options.map(function (o, i) { return (i + 1) + ")  " + ((types[o.key] || {}).name || o.key) + ": " + o.dates; }).join("\n");
  var ans = ui.prompt("Move " + name + " to another batch", "Now in: " + (from || "(no dates)") + "\n\n" + list +
    "\n\nType the number of the new batch:", ui.ButtonSet.OK_CANCEL);
  if (ans.getSelectedButton() !== ui.Button.OK) return;
  var pick = options[+ans.getResponseText().trim() - 1];
  if (!pick) { ui.alert("That's not one of the numbers in the list. Nothing was changed."); return; }
  if (normDates(pick.dates) === normDates(from) && pick.tab === sh.getName()) { ui.alert(name + " is already in that batch. Nothing was changed."); return; }
  // a batch shown on both regions' pages (weekend): the times of the region the person registered from
  var srcKey = Object.keys(SETTINGS.TABS).filter(function (k) { return SETTINGS.TABS[k] === sh.getName(); })[0];
  var region = (types[srcKey] && types[srcKey].region) || regionOfTime(get("Bootcamp time"));
  if (types[pick.key] && !types[pick.key].region) pick.time = batchTimeText(pick.key, pick.day1, region) || pick.time;
  if (ui.alert("Move " + name + " (" + email + ")",
      "From: " + (from || "(no dates)") + " (" + sh.getName() + ")\nTo: " + pick.dates + " (" + pick.tab + ")\n\nThey'll get a new confirmation email and WhatsApp with the new dates.",
      ui.ButtonSet.YES_NO) !== ui.Button.YES) return;

  var lock = LockService.getUserLock();          // row writes only: the email run doesn't block this
  if (!lock.tryLock(120000)) {
    ui.alert("The sheet is busy with another update. Please try again in a minute. Nothing was changed.");
    return;
  }
  var dest, destRow;
  try {
    var record = {};
    head.forEach(function (h, i) { if (h) record[h] = vals[i]; });
    record["Bootcamp dates"] = pick.dates;
    record["Bootcamp time"] = pick.time;
    record["Emails sent"] = "1, 2";                                   // new batch's emails; no second email 2
    var stamp = Utilities.formatDate(new Date(), REMINDER_SETTINGS.TIME_ZONE, "d MMM yyyy");
    record["Comments"] = (String(record["Comments"] || "").trim() ? record["Comments"] + " · " : "") + "Moved from " + (from || "?") + " on " + stamp;
    dest = ss.getSheetByName(pick.tab) || getTab(pick.tab);
    var same = dest.getName() === sh.getName();
    destRow = placeWithBatch(dest, record, pick.dates, same ? row : 0);   // with that batch's other registrations
    if (same && row >= destRow) row++;                                 // inserted above it: the original moved down one
    else if (same) destRow--;                                          // original above it: the new row moves up once it's gone
    sh.deleteRow(row);
  } finally { lock.releaseLock(); }

  var entry = { firstName: firstNameOf(name), email: email.toLowerCase(), phone: String(get("Phone")), dates: pick.dates,
                times: pick.time, mode: "Online (English)", moved: true };
  var mailed = SETTINGS.SEND_EMAIL && sendConfirmation(entry);
  var wa = SETTINGS.SEND_WHATSAPP ? sendWhatsApp(entry) : null;
  try { refreshYellowRows(); } catch (err) { console.error(err); }
  ui.alert(name + " moved ✓", "Now in: " + pick.dates + " (" + dest.getName() + " tab, row " + destRow + ")\n\n" +
    "Confirmation email: " + (mailed ? "sent" : "NOT sent – check the email address") + "\n" +
    "WhatsApp: " + (!wa ? "not sent (WhatsApp not set up)" : wa.ok ? "sent" : "NOT sent – " + String(wa.detail).slice(0, 120)), ui.ButtonSet.OK);
}

/**
 * Inserts a registration row right after the last row of the given batch (dates) in that tab, or after the last
 * row with data if the batch has no registrations yet. `skipRow` = the person's current row (not counted).
 * Returns the new row's number.
 */
function placeWithBatch(sh, record, dates, skipRow) {
  addMissingHeadings(sh);
  var head = headings(sh), cDates = head.indexOf("Bootcamp dates"), last = sh.getLastRow(), after = 0, lastData = 1;
  var vals = last > 1 ? sh.getRange(2, 1, last - 1, head.length).getValues() : [];
  vals.forEach(function (v, i) {
    var r = i + 2;
    if (r === skipRow) return;
    if (v.some(function (x) { return x !== "" && x !== false; })) lastData = r;
    if (normDates(v[cDates]) === normDates(dates)) after = r;
  });
  var at = (after || lastData) + 1;
  sh.insertRowBefore(at);
  sh.getRange(at, 1, 1, head.length).setValues([head.map(function (h) { return h in record ? safeCell(record[h]) : ""; })])
    .setFontWeight("normal").setBackground(null);                  // not styled like a yellow row above it
  var sent = head.indexOf("Emails sent") + 1;
  if (sent) sh.getRange(at, sent).setNumberFormat("@").setValue(record["Emails sent"]);
  var tick = SpreadsheetApp.newDataValidation().requireCheckbox().build();
  TICK_COLUMNS.forEach(function (h) { var c = head.indexOf(h) + 1; if (c) sh.getRange(at, c).setDataValidation(tick); });
  return at;
}

/** The next 3 weeks of each batch: rows already in the Settings tab, then the weeks after, worked out the same way. */
function upcomingBatches() {
  var now = Date.now(), latest = {}, out = [], seen = {};
  readBatches().forEach(function (b) {
    if (!latest[b.key] || b.day1 > latest[b.key].day1) latest[b.key] = b;
    if (b.day1.getTime() > now && !seen[b.key + normDates(b.dates)]) {
      seen[b.key + normDates(b.dates)] = true;
      out.push({ key: b.key, tab: b.tab, dates: b.dates, time: b.time, day1: b.day1 });
    }
  });
  Object.keys(latest).forEach(function (k) {
    var b = latest[k], gap = b.day2 ? b.day2.getTime() - b.day1.getTime() : 864e5;
    for (var w = 1; out.filter(function (o) { return o.key === k; }).length < 3 && w < 10; w++) {
      var d1 = new Date(b.day1.getTime() + w * 7 * 864e5);
      if (d1.getTime() <= now) continue;
      var dates = bootcampDates(d1, new Date(d1.getTime() + gap));
      if (seen[k + normDates(dates)]) continue;
      seen[k + normDates(dates)] = true;
      out.push({ key: k, tab: b.tab, dates: dates, time: batchTimeText(k, d1) || b.time, day1: d1 });
    }
  });
  var order = Object.keys(REMINDER_SETTINGS.BATCH_TYPES || {});
  return out.sort(function (a, b) { return a.key === b.key ? a.day1 - b.day1 : order.indexOf(a.key) - order.indexOf(b.key); });
}

/**
 * Bootcamp → Connect Meta ads: asks for the read-only token and the ad account number, saves them in Script
 * Properties (META_ADS_TOKEN, META_AD_ACCOUNT_ID) and checks them by reading the last 7 days' spend.
 */
function connectMetaAds() {
  var ui = SpreadsheetApp.getUi(), props = PropertiesService.getScriptProperties();
  var t = ui.prompt("Connect Meta ads (1 of 2)", "Paste the read-only token (ads_read) from Business settings → System users:", ui.ButtonSet.OK_CANCEL);
  if (t.getSelectedButton() !== ui.Button.OK || !t.getResponseText().trim()) return;
  var a = ui.prompt("Connect Meta ads (2 of 2)", "Ad account number (digits only, from Ads Manager, top left):", ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  var acct = a.getResponseText().replace(/\D/g, "");
  if (!acct) { ui.alert("That doesn't look like an ad account number. Nothing was saved."); return; }
  props.setProperty("META_ADS_TOKEN", t.getResponseText().trim());
  props.setProperty("META_AD_ACCOUNT_ID", acct);
  var tz = REMINDER_SETTINGS.TIME_ZONE, now = new Date();
  var res = metaCampaignSpend(Utilities.formatDate(new Date(now.getTime() - 7 * 864e5), tz, "yyyy-MM-dd"),
                              Utilities.formatDate(new Date(now.getTime() - 864e5), tz, "yyyy-MM-dd"));
  if (res.error) { ui.alert("Saved, but Meta replied with an error:\n\n" + res.error + "\n\nCheck the token (ads_read) and the ad account number, then run this again."); return; }
  var total = res.campaigns.reduce(function (n, c) { return n + c.spend; }, 0);
  ui.alert("Connected ✓\n\nAd spend in the last 7 days: " + money(total, res.currency) + " across " +
    res.campaigns.filter(function (c) { return c.spend > 0; }).length + " campaigns.\n\nThe yellow rows get their ad spend at the next check (within 15 minutes).");
}

/** Spend per campaign for the dates (inclusive). */
function metaCampaignSpend(since, until) {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty("META_ADS_TOKEN"), acct = String(props.getProperty("META_AD_ACCOUNT_ID") || "").replace(/\D/g, "");
  if (!token || !acct) return { error: "Meta ad account not connected yet" };
  try {
    var url = "https://graph.facebook.com/v21.0/act_" + acct + "/insights?level=campaign&fields=campaign_name,spend,account_currency&limit=500" +
      "&time_range=" + encodeURIComponent(JSON.stringify({ since: since, until: until })) + "&access_token=" + encodeURIComponent(token);
    var out = { campaigns: [], currency: "INR" };
    for (var page = 0; url && page < 10; page++) {
      var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      var body = JSON.parse(res.getContentText() || "{}");
      if (res.getResponseCode() !== 200) return { error: (body.error && body.error.message) || "Meta returned " + res.getResponseCode() };
      (body.data || []).forEach(function (r) {
        out.campaigns.push({ name: String(r.campaign_name || ""), spend: +r.spend || 0 });
        if (r.account_currency) out.currency = r.account_currency;
      });
      url = body.paging && body.paging.next;
    }
    return out;
  } catch (err) { return { error: String(err) }; }
}

/** Brings the yellow rows of a tab (or of both registrations tabs) up to date. Only changed cells are written. */
function refreshYellowRows(sh) {
  var tabs = sh ? [sh] : Object.keys(SETTINGS.TABS).map(function (k) {
    return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SETTINGS.TABS[k]);
  });
  var batches = readBatches(), props = PropertiesService.getScriptProperties();
  tabs.forEach(function (t) {
    if (!t || t.getLastRow() < 2) return;
    var first = t.getRange(2, 1, t.getLastRow() - 1, 1).getValues();
    first.forEach(function (v, i) {
      var m = String(v[0]).match(/^Leads for (.+?\)):/);
      if (!m) return;
      var st = batchStats(t, m[1]), text = yellowText(m[1], st, t.getName()), colour = purchaseColour(m[1], st, batches, t.getName());
      var key = "YCOLOUR|" + t.getName() + "|" + normDates(m[1]);
      if (text === String(v[0]) && (props.getProperty(key) || "") === colour) return;   // nothing changed
      var cell = t.getRange(i + 2, 1);
      var line = "No. of purchases: " + st.bought.n, at = text.indexOf(line);
      if (colour && at >= 0) {
        cell.setRichTextValue(SpreadsheetApp.newRichTextValue().setText(text)
          .setTextStyle(at, at + line.length, SpreadsheetApp.newTextStyle().setForegroundColor(colour).build()).build());
      } else cell.setValue(text);
      cell.setWrapStrategy(SpreadsheetApp.WrapStrategy.OVERFLOW);
      props.setProperty(key, colour);
    });
  });
}

/**
 * Colour of the "No. of purchases" line: blue once the batch has a purchase, red if it has none once the
 * bootcamp is over (4 hours after Day 2 starts), and the normal colour ("") before that.
 */
var PURCHASE_BLUE = "#1565C0", PURCHASE_RED = "#D32F2F";
function purchaseColour(dates, st, batches, tab) {
  if (st.bought.n > 0) return PURCHASE_BLUE;
  var b = batches.filter(function (x) { return normDates(x.dates) === normDates(dates) && (!tab || x.tab === tab); })[0];
  var over = !b || !b.day2 || Date.now() > b.day2.getTime() + 4 * 3600e3;   // no longer in Settings = long over
  return over ? PURCHASE_RED : "";
}

/** Ticking or unticking Purchased / attendance updates the yellow row straight away. */
function onEdit(e) {
  try {
    var sh = e && e.range && e.range.getSheet();
    if (!sh || Object.keys(SETTINGS.TABS).map(function (k) { return SETTINGS.TABS[k]; }).indexOf(sh.getName()) === -1) return;
    var head = headings(sh), c1 = e.range.getColumn(), c2 = c1 + e.range.getNumColumns() - 1;
    var hit = TICK_COLUMNS.some(function (h) { var c = head.indexOf(h) + 1; return c >= c1 && c <= c2; });
    var cBought = head.indexOf("Purchased") + 1;
    if (cBought >= c1 && cBought <= c2) notePurchaseDates(sh, head, e.range.getRow(), e.range.getNumRows());
    if (hit) refreshYellowRows(sh);
  } catch (err) { console.error(err); }
}

/** Ticking Purchased notes today's date in "Purchased on" (unticking clears it), for the monthly report. */
function notePurchaseDates(sh, head, row, rows) {
  var cBought = head.indexOf("Purchased") + 1, cOn = head.indexOf("Purchased on") + 1, cEmail = head.indexOf("Email") + 1;
  if (!cOn) {                                                        // add the column the first time
    cOn = head.length + 1;
    sh.getRange(1, cOn).setValue("Purchased on").setFontWeight("bold").setBackground("#004AAD").setFontColor("#ffffff");
  }
  var ticks = sh.getRange(row, cBought, rows, 1).getValues(), on = sh.getRange(row, cOn, rows, 1).getValues();
  var emails = cEmail ? sh.getRange(row, cEmail, rows, 1).getValues() : ticks;
  for (var i = 0; i < rows; i++) {
    if (row + i < 2 || !String(emails[i][0]).trim()) continue;
    if (ticks[i][0] === true && !on[i][0]) sh.getRange(row + i, cOn).setValue(new Date()).setNumberFormat("dd mmm yyyy");
    else if (ticks[i][0] !== true && on[i][0]) sh.getRange(row + i, cOn).clearContent();
  }
}

// ===================== Purchased / attendance tick boxes =====================

/**
 * The TICK_COLUMNS (Purchased, Attendance Day 1 / Day 2 / at sales pitch) get tick boxes on every row
 * (a ticked Purchased turns the row light green).
 * Yellow rows get no tick boxes, and their text is brought up to date. Safe to run again.
 */
function prepareTrackingColumns(sh) {
  var head = headings(sh), col = function (h) { return head.indexOf(h) + 1; };
  var cBought = col("Purchased"), cNote = col("Comments");
  var ticks = TICK_COLUMNS.map(col).filter(Boolean);
  if (!cBought) return;
  var rows = sh.getMaxRows() - 1, last = sh.getLastRow(), tick = SpreadsheetApp.newDataValidation().requireCheckbox().build();
  // tick boxes only on rows that have a registration (an empty tick box counts as data in Sheets)
  ticks.forEach(function (c) {
    if (last > 1) sh.getRange(2, c, last - 1, 1).setDataValidation(tick);
    if (rows > last - 1) sh.getRange(last + 1, c, rows - (last - 1), 1).clearDataValidations();
  });
  // a ticked Purchased box turns the whole row light green
  var green = "=$" + colLetter(cBought) + "2=TRUE";
  var rules = sh.getConditionalFormatRules().filter(function (r) {
    var c = r.getBooleanCondition();
    return !(c && /^=\$[A-Z]+2=TRUE$/.test(String(c.getCriteriaValues()[0])));          // replace our old rule
  });
  rules.push(SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied(green).setBackground("#C8E6C9")
    .setRanges([sh.getRange(2, 1, rows, Math.max(sh.getLastColumn(), head.length))]).build());
  sh.setConditionalFormatRules(rules);
  if (last < 2) return;
  var first = sh.getRange(2, 1, last - 1, 1).getValues();
  var notes = cNote ? sh.getRange(2, cNote, last - 1, 1).getFormulas() : [];
  first.forEach(function (v, i) {
    if (!/^(Leads for |Next bootcamp)/.test(String(v[0]))) return;
    var row = i + 2;
    ticks.forEach(function (c) { sh.getRange(row, c).clearDataValidations().clearContent(); });   // no tick boxes in the yellow row or blue line
    if (/^Next bootcamp/.test(String(v[0]))) return;
    var cPaid = col("Paid/Free?");                             // so the leads text isn't cut off
    if (cPaid && String(sh.getRange(row, cPaid).getValue()) === "FREE") sh.getRange(row, cPaid).clearContent();
    if (cNote && /^=ARRAYFORMULA\(LET\(dts/.test(notes[i][0])) sh.getRange(row, cNote).clearContent();   // the old count
  });
  refreshYellowRows(sh);
}

function colLetter(c) { var s = ""; for (; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s; return s; }

// ===================== monthly report (1st of each month) =====================

/**
 * On the 1st of each month (9 AM): last month's leads (each email once), leads per country and the Meta ad
 * spend, by email to ADMIN_EMAIL and as a row in the "Monthly summary" tab. You can also run it any time:
 * it reports on the previous calendar month.
 * Ad spend needs two Script Properties: META_ADS_TOKEN (read-only token) and META_AD_ACCOUNT_ID (the number only).
 */
function monthlyReport() {
  var tz = REMINDER_SETTINGS.TIME_ZONE, now = new Date();
  var thisMonth = Utilities.parseDate(Utilities.formatDate(now, tz, "yyyy-MM") + "-01 00:00", tz, "yyyy-MM-dd HH:mm");
  var lastMonth = Utilities.parseDate(Utilities.formatDate(new Date(thisMonth.getTime() - 864e5), tz, "yyyy-MM") + "-01 00:00", tz, "yyyy-MM-dd HH:mm");
  var label = Utilities.formatDate(lastMonth, tz, "MMMM yyyy");
  var inMonth = function (d) { return d && d >= lastMonth && d < thisMonth; };
  var leads = { seen: {}, by: {}, n: 0 }, buys = { seen: {}, by: {}, n: 0 };
  var add = function (t, email, country) {
    if (t.seen[email]) return;
    t.seen[email] = true; t.n++; t.by[country] = (t.by[country] || 0) + 1;
  };
  Object.keys(SETTINGS.TABS).forEach(function (k) {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SETTINGS.TABS[k]);
    if (!sh || sh.getLastRow() < 2) return;
    var head = headings(sh), col = function (h) { return head.indexOf(h); };
    var c = { ts: col("Timestamp"), email: col("Email"), country: col("Country"), phone: col("Phone"), status: col("Status"),
              bought: col("Purchased"), on: col("Purchased on") };
    sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues().forEach(function (v) {
      var ts = v[c.ts] instanceof Date ? v[c.ts] : toDate(v[c.ts]);
      var email = String(v[c.email]).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || /payment pending/i.test(String(v[c.status]))) return;
      var country = c.country >= 0 && String(v[c.country]).trim() || countryFromPhone(c.phone >= 0 ? v[c.phone] : "");
      country = SHORT_COUNTRY[country] || country;
      if (inMonth(ts)) add(leads, email, country);
      var ticked = c.bought >= 0 && (v[c.bought] === true || /^(true|yes|y)$/i.test(String(v[c.bought]).trim()));
      if (ticked) {
        var on = c.on >= 0 && v[c.on] instanceof Date ? v[c.on] : ts;      // older ticks have no date: registration date
        if (inMonth(on)) add(buys, email, country);
      }
    });
  });
  var list = function (t) {
    return Object.keys(t.by).sort(function (x, y) { return t.by[y] - t.by[x] || (x < y ? -1 : 1); })
      .map(function (k) { return k + ": " + t.by[k]; }).join(", ");
  };
  var ads = metaAdSpend(Utilities.formatDate(lastMonth, tz, "yyyy-MM-dd"),
                        Utilities.formatDate(new Date(thisMonth.getTime() - 864e5), tz, "yyyy-MM-dd"));
  var spend = ads.error ? "" : money(ads.spend, ads.currency);
  var perLead = !ads.error && leads.n ? money(ads.spend / leads.n, ads.currency) : "";

  var lines = ["Monthly report: " + label, "",
    "Meta ad spend: " + (spend || "not available (" + ads.error + ")"),
    "Total leads: " + leads.n + (perLead ? "  (cost per lead: " + perLead + ")" : ""),
    "Leads per country: " + (list(leads) || "none"),
    "Total purchases: " + buys.n,
    "Purchases per country: " + (list(buys) || "none"), "",
    "Leads: each email address counted once, by registration date; unfinished payments not counted.",
    "Purchases: people ticked Purchased, by the date the box was ticked."];
  var plural = function (n, word) { return n + " " + word + (n === 1 ? "" : "s"); };
  notifyAdmin(label + ": " + plural(leads.n, "lead") + ", " + plural(buys.n, "purchase") + (spend ? ", " + spend + " ad spend" : ""), lines.join("\n"));

  var HEAD = ["Month", "Total leads", "Leads per country", "Purchases", "Purchases per country", "Meta ad spend", "Cost per lead"];
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sum = ss.getSheetByName("Monthly summary");
  if (!sum) {
    sum = ss.insertSheet("Monthly summary");
    sum.appendRow(HEAD);
    sum.setFrozenRows(1);
  } else if (String(sum.getRange(1, 4).getValue()) === "Meta ad spend") {
    sum.insertColumnsAfter(3, 2);                                    // older tab: make room for the purchases
    sum.getRange(1, 1, 1, HEAD.length).setValues([HEAD]);
  }
  sum.getRange(1, 1, 1, HEAD.length).setFontWeight("bold").setBackground("#004AAD").setFontColor("#ffffff");
  sum.appendRow([label, leads.n, list(leads), buys.n, list(buys), spend || "n/a", perLead || "n/a"]);
}

// ===================== daily leads tab =====================

/**
 * The "Daily leads" tab: one row per day (India time, newest on top): total leads, leads per country, and the
 * Instagram (organic) sign-ups from the /we page, which are not in the per-country list, then the leads of each
 * batch tab (DAILY_TABS; Instagram sign-ups count in weekend-sat-sun).
 * Next to the total: that day's Meta ad spend (whole ad account, read-only token; days as Meta counts them, in the ad
 * account's time zone; today's figure grows during the day; Meta is asked once an hour), and the cost per lead (spend ÷ leads that day,
 * Instagram (organic) sign-ups left out; empty when there were no such leads).
 * E.g. 17-Dec-2026 | 16 | ₹4,250 | ₹327 | India 8, New Zealand 2, Singapore 1, Australia 1, UAE 1 | 3 | 4 | 2 | 3 | 4 | 3
 * Counted like the monthly report: each email once a day, unfinished payments left out. Updated every 15 minutes;
 * days older than 30 days are kept as they are (so deleting old rows from a batch tab doesn't change them).
 */
var DAILY_TABS = ["morning-mon-tue", "evening-mon-tue", "morning-wed-thu", "evening-wed-thu", "weekend-sat-sun"];

function updateDailyLeads() {
  var tz = REMINDER_SETTINGS.TIME_ZONE, ss = SpreadsheetApp.getActiveSpreadsheet();
  var days = {};                                                   // "2026-12-17" → { seen, n, by, insta, tabs }
  Object.keys(SETTINGS.TABS).forEach(function (k) {
    var sh = ss.getSheetByName(SETTINGS.TABS[k]);
    if (!sh || sh.getLastRow() < 2) return;
    var head = headings(sh), col = function (h) { return head.indexOf(h); };
    var c = { ts: col("Timestamp"), email: col("Email"), country: col("Country"), phone: col("Phone"),
              status: col("Status"), page: col("Page") };
    if (c.ts < 0 || c.email < 0) return;
    sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues().forEach(function (v) {
      var ts = v[c.ts] instanceof Date ? v[c.ts] : toDate(v[c.ts]);
      var email = String(v[c.email]).trim().toLowerCase();
      if (!ts || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || /payment pending/i.test(String(v[c.status]))) return;
      var key = Utilities.formatDate(ts, tz, "yyyy-MM-dd");
      var d = days[key] || (days[key] = { seen: {}, n: 0, by: {}, insta: 0, tabs: {} });
      var inTab = sh.getName() + "|" + email;                      // each email once a day in each tab
      if (!d.tabs[inTab]) { d.tabs[inTab] = true; d.tabs[sh.getName()] = (d.tabs[sh.getName()] || 0) + 1; }
      if (d.seen[email]) return;
      d.seen[email] = true; d.n++;
      if (c.page >= 0 && NOT_FROM_ADS.test(String(v[c.page]))) { d.insta++; return; }
      var country = c.country >= 0 && String(v[c.country]).trim() || countryFromPhone(c.phone >= 0 ? v[c.phone] : "");
      country = SHORT_COUNTRY[country] || country || "Unknown";
      d.by[country] = (d.by[country] || 0) + 1;
    });
  });

  var HEAD = ["Date", "Total leads", "Meta ad spend", "Cost per lead", "Leads per country", "Instagram (organic)"].concat(DAILY_TABS);
  var sh = ss.getSheetByName("Daily leads");
  if (!sh) {
    sh = ss.insertSheet("Daily leads");
    sh.setFrozenRows(1);
  } else if (String(sh.getRange(1, 3).getValue()) === "Leads per country") {
    sh.insertColumnAfter(2); sh.insertColumnAfter(2);              // the tab from before "Meta ad spend": make room, old rows move with it
  } else if (String(sh.getRange(1, 4).getValue()) === "Leads per country") {
    sh.insertColumnAfter(3);                                       // the tab from before "Cost per lead"
  }
  var recent = Utilities.formatDate(new Date(Date.now() - 30 * 864e5), tz, "yyyy-MM-dd");
  var props = PropertiesService.getScriptProperties(), last = +props.getProperty("DAILY_SPEND_AT") || 0;
  var spend = Date.now() - last < 55 * 60e3 ? { error: "read less than an hour ago" }   // Meta is asked once an hour
    : metaDailySpend(recent, Utilities.formatDate(new Date(), tz, "yyyy-MM-dd"));        // { days: { "2026-12-17": 1234.5 } } or { error }
  if (!spend.error) props.setProperty("DAILY_SPEND_AT", String(Date.now()));
  if (!spend.error) Object.keys(spend.days).forEach(function (key) {          // a day with spend but no leads still gets a row
    if (spend.days[key] > 0 && !days[key]) days[key] = { seen: {}, n: 0, by: {}, insta: 0, tabs: {} };
  });
  sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]);
  sh.getRange(1, 1, 1, HEAD.length).setFontWeight("bold").setBackground("#004AAD").setFontColor("#ffffff");
  var rows = {};                                                   // what the tab shows now, by day
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.length).getValues().forEach(function (r) {
    var d = r[0] instanceof Date ? r[0] : toDate(r[0]);
    if (d) rows[Utilities.formatDate(d, tz, "yyyy-MM-dd")] = r;
  });
  Object.keys(days).forEach(function (key) {
    if (rows[key] && key < recent && rows[key][6] !== "") return;  // older days stay as they were (once they have batch columns)
    var d = days[key];
    var list = Object.keys(d.by).sort(function (x, y) { return d.by[y] - d.by[x] || (x < y ? -1 : 1); })
      .map(function (k) { return k + " " + d.by[k]; }).join(", ");
    var paid = spend.error ? (rows[key] ? rows[key][2] : "") : Math.round((spend.days[key] || 0) * 100) / 100;   // Meta unreachable: keep what was there
    var fromAds = d.n - d.insta;                                   // cost per lead: Instagram (organic) sign-ups left out
    var cpl = fromAds > 0 && +paid > 0 ? Math.round(paid / fromAds) : "";
    rows[key] = [Utilities.parseDate(key + " 00:00", tz, "yyyy-MM-dd HH:mm"), d.n, paid, cpl, list, d.insta]
      .concat(DAILY_TABS.map(function (t) { return d.tabs[t] || 0; }));
  });
  var out = Object.keys(rows).sort().reverse().map(function (k) { return rows[k]; });
  if (!out.length) return;
  sh.getRange(2, 1, out.length, HEAD.length).setValues(out);
  sh.getRange(2, 1, out.length, 1).setNumberFormat("dd-MMM-yyyy");
  if (!spend.error) sh.getRange(2, 3, out.length, 2).setNumberFormat(spend.currency === "INR" ? "₹#,##0" : "#,##0.00");
  var extra = sh.getLastRow() - 1 - out.length;
  if (extra > 0) sh.getRange(out.length + 2, 1, extra, HEAD.length).clearContent();
}

/** Meta ad spend per day for the dates (inclusive): { days: { "2026-12-17": 1234.5 }, currency } or { error }. */
function metaDailySpend(since, until) {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty("META_ADS_TOKEN"), acct = String(props.getProperty("META_AD_ACCOUNT_ID") || "").replace(/\D/g, "");
  if (!token || !acct) return { error: "Meta ad account not connected yet" };
  try {
    var url = "https://graph.facebook.com/v21.0/act_" + acct + "/insights?fields=spend,account_currency&level=account&time_increment=1&limit=100" +
      "&time_range=" + encodeURIComponent(JSON.stringify({ since: since, until: until })) + "&access_token=" + encodeURIComponent(token);
    var out = { days: {}, currency: "INR" };
    for (var page = 0; url && page < 5; page++) {
      var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
      var body = JSON.parse(res.getContentText() || "{}");
      if (res.getResponseCode() !== 200) return { error: (body.error && body.error.message) || "Meta returned " + res.getResponseCode() };
      (body.data || []).forEach(function (r) {
        if (r.date_start) out.days[r.date_start] = (out.days[r.date_start] || 0) + (+r.spend || 0);
        if (r.account_currency) out.currency = r.account_currency;
      });
      url = body.paging && body.paging.next;
    }
    return out;
  } catch (err) { return { error: String(err) }; }
}

/** Total Meta ad spend for the dates (inclusive), read with a read-only token. */
function metaAdSpend(since, until) {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty("META_ADS_TOKEN"), acct = String(props.getProperty("META_AD_ACCOUNT_ID") || "").replace(/\D/g, "");
  if (!token || !acct) return { error: "Meta ad account not connected yet" };
  try {
    var url = "https://graph.facebook.com/v21.0/act_" + acct + "/insights?fields=spend,account_currency&level=account" +
      "&time_range=" + encodeURIComponent(JSON.stringify({ since: since, until: until })) + "&access_token=" + encodeURIComponent(token);
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    var body = JSON.parse(res.getContentText() || "{}");
    if (res.getResponseCode() !== 200) return { error: (body.error && body.error.message) || "Meta returned " + res.getResponseCode() };
    var row = (body.data || [])[0] || {};
    return { spend: +row.spend || 0, currency: row.account_currency || "INR" };
  } catch (err) { return { error: String(err) }; }
}
function money(n, currency) {
  var s = String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return (currency === "INR" ? "₹" : currency + " ") + s;
}
var SHORT_COUNTRY = { "United Arab Emirates": "UAE", "United States": "USA", "United Kingdom": "UK" };
// Paid buyers' rows have no country: use the phone number's dialling code (longest match first)
var DIAL_CODES = { "971": "UAE", "966": "Saudi Arabia", "974": "Qatar", "968": "Oman", "973": "Bahrain", "965": "Kuwait",
  "977": "Nepal", "852": "Hong Kong", "880": "Bangladesh", "353": "Ireland", "254": "Kenya", "234": "Nigeria", "94": "Sri Lanka",
  "92": "Pakistan", "91": "India", "65": "Singapore", "64": "New Zealand", "61": "Australia", "60": "Malaysia",
  "49": "Germany", "44": "UK", "33": "France", "31": "Netherlands", "27": "South Africa", "1": "USA/Canada" };
function countryFromPhone(phone) {
  var d = String(phone || "").replace(/[^\d+]/g, "");
  if (d.charAt(0) !== "+" && d.length < 11) return "Not given";        // no dialling code to go by
  d = d.replace("+", "");
  for (var n = 3; n >= 1; n--) if (DIAL_CODES[d.slice(0, n)]) return DIAL_CODES[d.slice(0, n)];
  return "Other";
}

/** The time zones shown for a batch: its region's, or for the weekend the given region's (none given: both, India first). */
function batchZones(key, region) {
  var t = (REMINDER_SETTINGS.BATCH_TYPES || {})[key], z = REMINDER_SETTINGS.REGION_ZONES || {};
  if (!t) return null;
  var r = t.region || region;
  if (r === "india") return (z.evening || []).filter(function (x) { return x.tz === "Asia/Kolkata"; });
  if (r) return z[r] || null;
  var out = (z.evening || []).slice();
  (z.morning || []).slice().reverse().forEach(function (x) {
    if (!out.some(function (y) { return y.tz === x.tz; })) out.push(x);
  });
  return out;                                   // India, UAE, Saudi, Singapore & HK, Australia, New Zealand
}

/** Which region's page a row came from: its time text names the morning countries, or else the evening ones. */
function regionOfTime(timeText) {
  var t = String(timeText || "");
  if (/New Zealand|Australia|Singapore|Hong Kong/i.test(t)) return "morning";
  return /\(India\)/.test(t) && !/UAE|Saudi/i.test(t) ? "india" : "evening";      // the paid page shows India only
}

/** "6:30 PM NZDT (New Zealand) / 4:30 PM AEDT (Australia) / …" for a batch in BATCH_TYPES ("" if not listed). */
function batchTimeText(key, day1, region) {
  var zones = batchZones(key, region);
  if (!zones || !day1) return "";
  return zones.map(function (z) {
    var off = function (d) {
      var s = Utilities.formatDate(d, z.tz, "Z");                      // e.g. "+1300"
      return (s.charAt(0) === "-" ? -1 : 1) * (+s.slice(1, 3) * 60 + +s.slice(3, 5));
    };
    var y = +Utilities.formatDate(day1, "UTC", "yyyy");
    var std = Math.min(off(new Date(Date.UTC(y, 0, 1))), off(new Date(Date.UTC(y, 6, 1))));
    var abbr = z.abbr ? z.abbr[off(day1) > std && z.abbr[1] ? 1 : 0] : "";
    var time = Utilities.formatDate(day1, z.tz, "h:mm a").replace(":00 ", " ");
    return time + (abbr ? " " + abbr : "") + " (" + z.label + ")";
  }).join(" / ");
}

/** Dates written the same way as on the landing pages, e.g. "9th & 10th Nov 2026 (Mon–Tue)". */
function bootcampDates(d1, d2) {
  var f = function (d, pattern) { return Utilities.formatDate(d, REMINDER_SETTINGS.TIME_ZONE, pattern); };
  var day = function (d) {
    var n = +f(d, "d"), t = n % 10, teen = n > 10 && n < 14;
    return n + (teen ? "th" : t === 1 ? "st" : t === 2 ? "nd" : t === 3 ? "rd" : "th");
  };
  var sameYear = f(d1, "yyyy") === f(d2, "yyyy");
  var first = day(d1) + (sameYear && f(d1, "MM") === f(d2, "MM") ? "" : " " + f(d1, sameYear ? "MMM" : "MMM yyyy"));
  return first + " & " + day(d2) + " " + f(d2, "MMM yyyy") + " (" + f(d1, "EEE") + "–" + f(d2, "EEE") + ")";
}

/** Everyone registered for this batch (rows whose "Bootcamp dates" match the Settings row). */
function batchRows(b) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(b.tab);
  if (!sh || sh.getLastRow() < 2) return [];
  var head = headings(sh);
  var col = function (h) { return head.indexOf(h); };
  var c = { dates: col("Bootcamp dates"), ts: col("Timestamp"), name: col("First name"), email: col("Email"),
            sent: col("Emails sent"), unsub: col("Unsubscribed"), status: col("Status"), bought: col("Purchased"),
            phone: col("Phone"), time: col("Bootcamp time") };
  var want = normDates(b.dates);
  var vals = sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues();
  var out = [];
  vals.forEach(function (v, i) {
    if (normDates(v[c.dates]) !== want) return;
    var email = String(v[c.email]).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return;
    if (/payment pending/i.test(String(v[c.status]))) return;
    var name = String(v[c.name]).trim();
    out.push({ sheet: sh, row: i + 2, sentCol: c.sent + 1, ts: v[c.ts] instanceof Date ? v[c.ts] : toDate(v[c.ts]),
               name: name, firstName: firstNameOf(name), email: email, phone: c.phone >= 0 ? String(v[c.phone]) : "",
               time: c.time >= 0 ? String(v[c.time]).trim() : "",
               sent: sentText(c.sent >= 0 ? v[c.sent] : ""), unsub: c.unsub >= 0 && !!v[c.unsub],
               purchased: c.bought >= 0 && (v[c.bought] === true || /^(true|yes|y)$/i.test(String(v[c.bought]).trim())) });
  });
  // ticked "Purchased" on any of a person's rows counts for all of them (people who registered twice)
  var bought = {};
  out.forEach(function (r) { if (r.purchased) bought[r.email] = true; });
  out.forEach(function (r) { r.purchased = !!bought[r.email]; });
  return out;
}

function dueTime(b, e) {
  var anchor = e.anchor === "day1" ? b.day1 : e.anchor === "day2" ? b.day2 : null;
  return anchor ? new Date(anchor.getTime() + e.minutes * 60e3) : null;
}
function doneKey(b, e) { return "DONE|" + b.key + "|" + b.day1.getTime() + "|" + e.id; }
function isDone(b, e) { return !!PropertiesService.getScriptProperties().getProperty(doneKey(b, e)); }
function markDone(b, e) { PropertiesService.getScriptProperties().setProperty(doneKey(b, e), String(Date.now())); }

// "Emails sent" column holds e.g. "1, 2, 3, 7✗" (✗ = failed, "2-" = skipped)
function hasSent(r, id) { return r.sent.split(/,\s*/).indexOf(String(id)) !== -1; }
function addSentMark(r, mark) {
  r.sent = r.sent ? r.sent + ", " + mark : String(mark);
  // plain text, so Google Sheets never turns "1, 2" into a date or a number
  if (r.sentCol > 0) r.sheet.getRange(r.row, r.sentCol).setNumberFormat("@").setValue(r.sent);
}
// Reads the "Emails sent" cell. Older cells may have been turned into a date by Sheets ("1, 2" → 2 Jan):
// rebuild the list from it ("month, day") so nobody gets an email twice.
function sentText(v) {
  if (v instanceof Date) return (v.getMonth() + 1) + ", " + v.getDate();
  if (typeof v === "number") return String(v);
  var s = String(v || "");
  var m = s.match(/^\w{3} \w{3} \d{2} \d{4} [^,]*(, .*)?$/);           // "Fri Jan 02 2026 … GMT…, 2" from an earlier mix-up
  if (m) { var d = new Date(s.split(",")[0]); if (!isNaN(d)) return (d.getMonth() + 1) + ", " + d.getDate() + (m[1] || ""); }
  return s;
}

function normDates(s) { return String(s || "").toLowerCase().replace(/[–—]/g, "-").replace(/\s+/g, ""); }
function toDate(v) {
  if (v instanceof Date && !isNaN(v)) return v;
  var s = String(v || "").trim();
  if (!s) return null;
  var formats = ["dd/MM/yyyy HH:mm", "d/M/yyyy H:mm", "yyyy-MM-dd HH:mm", "dd MMM yyyy, HH:mm"];
  for (var i = 0; i < formats.length; i++) {
    try { var d = Utilities.parseDate(s, REMINDER_SETTINGS.TIME_ZONE, formats[i]); if (d && !isNaN(d)) return d; } catch (err) {}
  }
  return null;
}
function fmt(d) { return Utilities.formatDate(d, REMINDER_SETTINGS.TIME_ZONE, "EEE d MMM yyyy, h:mm a"); }

// ===================== Attendance from EasyWebinar =====================
/*
 * A scheduled check (outside this script) reads who watched each session in EasyWebinar and posts it here
 * (doPost, action "attendance"): [{ email, day: 1 or 2, start: "2026-12-28 19:20" (IST, the webinar's start),
 * live: % of the session watched live, joined: true/false, replay: % of the replay watched }].
 * It only ever ticks boxes and raises the "% watched" numbers: nothing is unticked, no row is added, nobody is
 * emailed, and only people already in their batch's tab (same email) are touched. dry: true = only report.
 */
var ATTENDANCE = {
  PITCH_PERCENT: 74,     // Day 2 watched this much = still there when the sales pitch began (1:36 of 2:08:51; 1:46:27 of 2:23:40)
  WARM_PERCENT: 50,
  EARLY_MINUTES: 10,     // each webinar starts 10 min before the bootcamp time ("starting soon" screen)
  DAY_MINUTES: 150,      // a session is over this long after the bootcamp time (Lead type is filled in after Day 1)
  KEEP_DAYS: 10,         // Lead type is kept up to date until this many days after Day 2
  MAX_RECORDS: 3000
};
var LEAD_COLOURS = { Hot: "#F4C7C3", Warm: "#FCE8B2", Cold: "#CFE2F3", Bought: "#C8E6C9" };

function handleAttendance(body) {
  var list = body && body.records;
  if (typeof list === "string") { try { list = JSON.parse(list); } catch (err) { list = null; } }
  if (!Array.isArray(list)) return { ok: false, error: "no records" };
  var dry = body.dry === true || String(body.dry) === "1" || String(body.dry) === "true";
  var batches = readBatches(), groups = {}, skipped = 0;
  list.slice(0, ATTENDANCE.MAX_RECORDS).forEach(function (x) {
    x = x || {};
    var email = String(x.email || "").trim().toLowerCase().slice(0, 120), day = Number(x.day), start = sessionStart(x.start);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || (day !== 1 && day !== 2) || !start) { skipped++; return; }
    var b = batches.filter(function (b) {                                     // the batch whose Day 1 / Day 2 this session was
      var t = day === 1 ? b.day1 : b.day2;
      return t && Math.abs(t.getTime() - ATTENDANCE.EARLY_MINUTES * 60e3 - start.getTime()) <= 30 * 60e3;
    })[0];
    if (!b) { skipped++; return; }
    var g = groups[b.tab + "|" + b.dates] = groups[b.tab + "|" + b.dates] || { b: b, people: {} };
    var p = g.people[email] = g.people[email] || { l1: 0, r1: 0, l2: 0, r2: 0 };
    var live = percent(x.live);
    if (!live && (x.joined === true || String(x.joined) === "true")) live = 1;   // joined, but EasyWebinar shows 0%
    p["l" + day] = Math.max(p["l" + day], live);
    p["r" + day] = Math.max(p["r" + day], percent(x.replay));
  });
  var res = { ok: true, dry: dry, skipped: skipped, matched: 0, unmatched: [], ticked: { day1: 0, day2: 0, pitch: 0 }, batches: [] };
  var lock = LockService.getUserLock();              // row writes only: the email run doesn't block this
  if (!dry) {
    lock.waitLock(120000);
    PropertiesService.getScriptProperties().setProperty("ATTENDANCE_READY", "1");   // from now on Lead type is kept up to date
  }
  try {
    Object.keys(groups).forEach(function (k) {
      var g = groups[k], b = g.b, sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(b.tab);
      if (!sh) return;
      if (!dry) addMissingHeadings(sh);
      var head = headings(sh), col = function (h) { return head.indexOf(h) + 1; };
      var c = { d1: col("Attendance Day 1"), d2: col("Attendance Day 2"), pitch: col("Attendance at time of sales pitch"), w: col("% watched") };
      var seen = {};
      batchRows(b).forEach(function (r) {
        var p = g.people[r.email];
        if (!p) return;
        if (!seen[r.email]) { seen[r.email] = true; res.matched++; }
        var tick = function (cc, yes, name) {
          if (!yes || !cc) return;
          var cell = sh.getRange(r.row, cc), v = cell.getValue();
          if (v === true || /^true$/i.test(String(v))) return;
          res.ticked[name]++;
          if (!dry) cell.setValue(true);
        };
        tick(c.d1, p.l1 > 0, "day1");
        tick(c.d2, p.l2 > 0, "day2");
        tick(c.pitch, p.l2 >= ATTENDANCE.PITCH_PERCENT, "pitch");
        if (c.w) {
          var cell = sh.getRange(r.row, c.w), old = parseWatched(cell.getValue());
          var merged = {};
          ["l1", "r1", "l2", "r2"].forEach(function (f) { merged[f] = Math.max(old[f], p[f]); });
          var text = watchedText(merged);
          if (text !== String(cell.getValue()) && !dry) cell.setNumberFormat("@").setValue(text);
        }
      });
      Object.keys(g.people).forEach(function (e) { if (!seen[e]) res.unmatched.push(e); });
      res.batches.push(b.tab + ": " + b.dates);
    });
    if (!dry) refreshLeadTypes();
  } finally { if (!dry) lock.releaseLock(); }
  res.leadTypes = dry ? null : leadTypeCounts();
  return res;
}

/** "2026-12-28 19:20:00" (IST) → Date, or null. */
function sessionStart(s) {
  var m = String(s || "").match(/^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/);
  return m ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) - 330 * 60e3) : null;
}
function percent(v) { var n = Math.round(Number(v)); return isFinite(n) ? Math.max(0, Math.min(100, n)) : 0; }

/** "% watched" cell: "Day 1: 94% · Day 2: 20% + replay 60%" ⇄ { l1, r1, l2, r2 }. */
function watchedText(w) {
  var part = function (d) {
    var l = w["l" + d], r = w["r" + d];
    if (!l && !r) return "";
    return "Day " + d + ": " + (l ? l + "%" : "—") + (r ? " + replay " + r + "%" : "");
  };
  return [part(1), part(2)].filter(Boolean).join(" · ");
}
function parseWatched(v) {
  var w = { l1: 0, r1: 0, l2: 0, r2: 0 };
  String(v || "").split("·").forEach(function (seg) {
    var m = seg.match(/Day ([12]):\s*(?:(\d+)%|—)(?:\s*\+\s*replay (\d+)%)?/);
    if (!m) return;
    w["l" + m[1]] = +(m[2] || 0);
    w["r" + m[1]] = +(m[3] || 0);
  });
  return w;
}
function leadType(w, purchased) {
  if (purchased) return "Bought";
  var d1 = Math.max(w.l1, w.r1), d2 = Math.max(w.l2, w.r2);
  if (d1 > 0 && d2 >= ATTENDANCE.PITCH_PERCENT) return "Hot";
  if (d1 >= ATTENDANCE.WARM_PERCENT || d2 >= ATTENDANCE.WARM_PERCENT) return "Warm";
  return "Cold";
}

/**
 * "Lead type" for everyone in batches whose Day 1 is over (until KEEP_DAYS after Day 2), from "% watched" and Purchased:
 * Bought (ticked Purchased), Hot (Day 1 and stayed until the Day 2 sales pitch), Warm (50%+ of a day, live or replay),
 * Cold (the rest, including people who didn't come). Runs with every email check and after each attendance update.
 */
function refreshLeadTypes() {
  if (!PropertiesService.getScriptProperties().getProperty("ATTENDANCE_READY")) return;   // set by the first real update
  var now = Date.now();
  readBatches().forEach(function (b) {
    if (now < b.day1.getTime() + ATTENDANCE.DAY_MINUTES * 60e3) return;
    var last = (b.day2 || b.day1).getTime();
    if (now > last + ATTENDANCE.KEEP_DAYS * 864e5) return;
    var rows = batchRows(b);
    if (!rows.length) return;
    var sh = rows[0].sheet;
    if (headings(sh).indexOf("Lead type") === -1) addMissingHeadings(sh);
    var head = headings(sh), cType = head.indexOf("Lead type") + 1, cW = head.indexOf("% watched") + 1;
    if (!cType) return;
    var n = sh.getLastRow() - 1, types = sh.getRange(2, cType, n, 1).getValues();
    var watched = cW ? sh.getRange(2, cW, n, 1).getValues() : [];
    rows.forEach(function (r) {
      var t = leadType(parseWatched(cW ? watched[r.row - 2][0] : ""), r.purchased);
      if (String(types[r.row - 2][0]) === t) return;
      sh.getRange(r.row, cType).setValue(t).setBackground(LEAD_COLOURS[t]).setFontWeight("bold");
    });
  });
}
function leadTypeCounts() {
  var out = {};
  readBatches().forEach(function (b) {
    var rows = batchRows(b);
    if (!rows.length) return;
    var sh = rows[0].sheet, c = headings(sh).indexOf("Lead type") + 1;
    if (!c) return;
    var n = {}, vals = sh.getRange(2, c, sh.getLastRow() - 1, 1).getValues();
    rows.forEach(function (r) { var t = String(vals[r.row - 2][0]); if (t) n[t] = (n[t] || 0) + 1; });
    if (Object.keys(n).length) out[b.tab + ": " + b.dates] = n;
  });
  return out;
}
