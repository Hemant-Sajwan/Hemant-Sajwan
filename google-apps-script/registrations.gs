/**
 * CISSP Accelerator – bootcamp registrations
 * ------------------------------------------------------------------
 * Paste this whole file into your Google Sheet:
 *   Extensions → Apps Script → replace everything → Save.
 * Then deploy it as a Web app (see SETUP.md next to this file).
 *
 * What it does for every registration from the pop-up form:
 *   1. Adds a row to the tab for the batch the person chose (created if missing), one tab per batch type:
 *      morning-mon-tue, morning-wed-thu, evening-mon-tue, evening-wed-thu, weekend-sat-sun.
 *      The page sends which one (the batch key, e.g. "morning" or "weekend").
 *      Your other tabs (and Pabbly) are never touched.
 *   2. Sends a confirmation email to the person (free-bootcamp entries only;
 *      paid-page entries haven't paid yet, so they are marked "Payment pending").
 *   3. Sends a WhatsApp confirmation (approved template) through the Meta WhatsApp
 *      Cloud API, once the keys are added (see WHATSAPP-SETUP.md). Same rule as the email.
 *
 * Paid registrations: Razorpay notifies Pabbly the moment a payment succeeds, and Pabbly
 * passes the buyer's details here (see PAID-SETUP.md). The row is marked PAID and the
 * same email and WhatsApp confirmations go out.
 *
 * Reminder and follow-up emails (2–20): see reminders.gs and emails.gs (REMINDERS-SETUP.md).
 */

// ================== SETTINGS – edit these if you like ==================
var SETTINGS = {
  // One tab per bootcamp batch. The left side is the "batch" value set at the top of each landing page.
  TABS: {
    morning: "morning-mon-tue",             // Mon–Tue 11 AM IST
    "morning-wed-thu": "morning-wed-thu",   // Wed–Thu 11 AM IST
    "evening-mon-tue": "evening-mon-tue",   // Mon–Tue 7:30 PM IST
    evening: "evening-wed-thu",             // Wed–Thu 7:30 PM IST
    weekend: "weekend-sat-sun"              // Sat–Sun 12 PM IST
  },
  // Tabs from the 2-batch version: renamed to the new names by themselves (nothing in them changes).
  OLD_TAB_NAMES: { "morning-bootcamp": "morning-mon-tue", "evening-bootcamp": "evening-wed-thu" },
  // Entries from a page with no (or an unknown) batch value go here.
  DEFAULT_TAB: "morning-mon-tue",

  SEND_EMAIL: true,                       // false = only save to the sheet
  FROM_NAME: "Hemant Sajwan",             // name people see as the sender
  REPLY_TO: "support@hemantsajwan.com",   // where replies go
  // Send from this address (Google Workspace). It must be the account that owns this sheet,
  // or a "Send mail as" alias of it in Gmail settings. Otherwise the email comes from the owner's address.
  FROM_ADDRESS: "support@hemantsajwan.com",
  EMAIL_SUBJECT: "You're registered: 2-Day CISSP Accelerator – Domain 1 Bootcamp",
  MOVED_SUBJECT: "Your new bootcamp dates: 2-Day CISSP Accelerator – Domain 1 Bootcamp",   // Bootcamp → Move to another batch

  // Optional: paste the Zoom link to include it in the email, e.g. "https://zoom.us/j/123..."
  // Leave "" and the email says the joining details will follow.
  ZOOM_LINK: "",

  // WhatsApp community link shown in the email (same as on the thank-you page)
  WHATSAPP_LINK: "https://chat.whatsapp.com/JMlNHqjLhQwAamcQGyh7eD",

  // Your regular WhatsApp number for queries, country code + digits only, e.g. "919876543210".
  // Shown in the email as a tap-to-chat link. Leave "" to show only the support email.
  SUPPORT_WHATSAPP: "919871157549",

  // ---- Paid registrations (Razorpay → Pabbly → this script) ----
  // Paid buyers fill in the form on the paid page first ("Payment pending" row in the batch they chose); the
  // payment is matched to that row by email (or phone). A payment that matches no row is booked into the next of
  // these batches (whichever starts first) and you get an email.
  PAID_BATCH_KEY: "evening",
  PAID_FALLBACK_KEYS: ["evening", "evening-mon-tue"],
  PAID_MATCH_DAYS: 14,          // a "Payment pending" row older than this isn't matched
  // Pabbly must send this secret with every payment (stored in Script Properties as PAID_SECRET),
  // so nobody else can add fake "paid" rows.

  // Paid-page entries: send the confirmation email only after payment (false),
  // or straight away like free entries (true).
  EMAIL_PAID_BEFORE_PAYMENT: false,

  // ---- WhatsApp confirmation (Meta WhatsApp Cloud API) ----
  // The access token and phone number ID are NOT stored here. They go in
  // Project Settings → Script Properties (WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID).
  // Until both are there, no WhatsApp message is sent.
  SEND_WHATSAPP: true,
  WHATSAPP_TEMPLATE: "bootcamp_registration",   // template name exactly as approved in WhatsApp Manager
  WHATSAPP_LANGUAGE: "en",                      // template language code, e.g. "en" or "en_US"
  // What fills the template's {{1}}, {{2}}, {{3}} ... in that order.
  // Choices: "firstName", "dates", "times", "mode", "email"
  WHATSAPP_PARAMS: ["firstName", "dates", "times"],
  // Your own WhatsApp number (with country code) for the testWhatsApp function, e.g. "+91 98765 43210"
  WHATSAPP_TEST_NUMBER: "919871157549",
  GRAPH_API_VERSION: "v23.0"
};
// =======================================================================

// Column order for the tabs. Each value is written under the column with the same heading,
// so you can also drag columns around in the sheet yourself (keep the headings unchanged).
var COLUMNS = ["Bootcamp dates", "Bootcamp time", "Paid/Free?", "Timestamp", "First name", "Email", "Phone",
               "Country", "Challenges", "Purchased",
               "Purchased on",    // filled in by itself when you tick Purchased (for the monthly report)
               "Attendance Day 1", "Attendance Day 2", "Attendance at time of sales pitch",
               "Lead type", "% watched",   // filled in from EasyWebinar (see handleAttendance in reminders)
               "Comments", "Page", "Status", "Emails sent", "Unsubscribed", "Payment ID"];
// Tick-box columns you fill in
var TICK_COLUMNS = ["Purchased", "Attendance Day 1", "Attendance Day 2", "Attendance at time of sales pitch"];

/** Receives each registration from the website form. */
function doPost(e) {
  var p = (e && e.parameter) || {};
  // Pabbly may send JSON instead of form fields
  if (e && e.postData && /json/i.test(e.postData.type || "")) {
    try { var body = JSON.parse(e.postData.contents || "{}"); Object.keys(body).forEach(function (k) { p[k] = String(body[k]); }); } catch (err) {}
  }

  // spam trap: people never fill this hidden field, bots usually do
  if (p.website) return reply({ ok: true });

  if (p.source === "razorpay") return reply(handlePaid(p));
  if (p.action === "attendance") {                 // who watched, from EasyWebinar (only ticks boxes, see handleAttendance)
    var att = {};
    try { att = JSON.parse((e.postData && e.postData.contents) || "{}"); } catch (err) {}
    return reply(handleAttendance(att));
  }

  var entry = {
    fullName: clean(p.first_name, 60),
    email: clean(p.email, 120).toLowerCase(),
    phone: clean(p.phone, 25),
    country: clean(p.country, 60),
    challenges: clean(p.challenges, 1000),
    page: clean(p.page, 60),
    dates: clean(p.bootcamp_dates, 80),
    times: clean(p.bootcamp_times, 120),
    mode: clean(p.bootcamp_mode, 60),
    batch: clean(p.batch, 20).toLowerCase()
  };
  if (!SETTINGS.TABS[entry.batch]) entry.batch = "";
  entry.firstName = firstNameOf(entry.fullName);   // greetings use the first name only
  if (!entry.firstName || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(entry.email) || /^\.|\.\.|\.@|@\./.test(entry.email) || !entry.phone) {
    return reply({ ok: false, error: "missing or invalid fields" });
  }

  var isPaid = /paid/i.test(entry.page);
  var status = isPaid ? "Payment pending" : "Registered";
  var emailed = false;

  // send the email first so its result can be recorded in the row
  if (SETTINGS.SEND_EMAIL && (!isPaid || SETTINGS.EMAIL_PAID_BEFORE_PAYMENT)) {
    emailed = sendConfirmation(entry);
    status += emailed ? " · email sent" : " · email NOT sent";
  }
  if (SETTINGS.SEND_WHATSAPP && (!isPaid || SETTINGS.EMAIL_PAID_BEFORE_PAYMENT)) {
    var wa = sendWhatsApp(entry);
    if (wa) status += wa.ok ? " · WhatsApp sent" : " · WhatsApp NOT sent";   // nothing added while not set up
  }

  var ts = new Date();
  addNextBatchesIfFree();   // a registration right after the switch: next week's row should be there
  var lock = LockService.getUserLock();
  lock.waitLock(120000);    // one row write at a time (held for a moment; the email run doesn't block it)
  try {
    var tab = getTab(tabFor(entry.batch));
    var newRow = appendByHeading(tab, {
      "Bootcamp dates": entry.dates, "Bootcamp time": entry.times, "Paid/Free?": isPaid ? "PAID" : "FREE", "Timestamp": ts,
      "First name": entry.fullName, "Email": entry.email, "Phone": entry.phone,
      "Country": entry.country, "Challenges": entry.challenges, "Page": entry.page, "Status": status,
      "Emails sent": emailed ? "1" : ""
    });
    if (/payment pending/i.test(status)) tab.getRange(newRow, 1, 1, headings(tab).length).setBackground(PENDING_GREY);
  } finally {
    lock.releaseLock();
  }
  warnIfDatesDiffer(entry.batch, entry.dates);
  onNewRegistration(ts);      // books email 2 (1 hour after registering), see reminders.gs
  return reply({ ok: true });
}

/** Tells you once if a page's dates don't match its row in the Settings tab (then reminders wouldn't reach those people). */
function warnIfDatesDiffer(batchKey, dates) {
  try {
    var rows = readBatches().filter(function (x) { return x.key === batchKey; });
    if (!rows.length || rows.some(function (x) { return normDates(x.dates) === normDates(dates); })) return;
    var b = latestBatch(batchKey);
    var key = "DATES_WARNED|" + batchKey + "|" + normDates(dates);
    var props = PropertiesService.getScriptProperties();
    if (props.getProperty(key)) return;
    props.setProperty(key, "1");
    notifyAdmin("Dates on the page don't match the Settings tab",
      "A registration for the " + batchKey + " batch came in with the dates \"" + dates + "\", but the Settings tab says \"" + b.dates +
      "\".\n\nPeople registered with different dates won't get the reminder emails. Check the day1 line in the BOOTCAMP block of the landing page and the Settings tab.");
  } catch (err) { console.error(err); }
}

/**
 * A paid registration passed on by Pabbly after a successful Razorpay payment.
 * Expected fields: secret, name, email, phone, payment_id (amount optional).
 * The buyer filled in the paid page's form first, so a "Payment pending" row is waiting in the batch they chose:
 * it's found by email (or phone) and marked Paid. No such row (e.g. they used an old Razorpay link): the buyer is
 * booked into the next paid batch (PAID_FALLBACK_KEYS) and you get an email so you can move them if needed.
 */
function handlePaid(p) {
  var secret = PropertiesService.getScriptProperties().getProperty("PAID_SECRET");
  if (!secret || p.secret !== secret) return { ok: false, error: "not allowed" };

  var fullName = clean(p.name, 80);
  var entry = {
    firstName: firstNameOf(fullName),   // greeting uses the first name only
    email: clean(p.email, 120).toLowerCase(),
    phone: clean(p.phone, 25),
    mode: "Online (English)",
    paymentId: clean(p.payment_id, 40)
  };
  if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(entry.email) || !entry.phone) {
    return { ok: false, error: "missing or invalid fields" };
  }
  if (entry.phone.charAt(0) !== "+" && /^\d{11,15}$/.test(entry.phone)) entry.phone = "+" + entry.phone;
  addNextBatchesIfFree();   // a payment right after the switch gets next week's dates

  var ts = new Date(), sh, row, match = null, fallback = null;
  var lock = LockService.getUserLock();
  lock.waitLock(120000);
  try {
    // the same payment can be passed on twice (retries); only the first one counts
    if (entry.paymentId && paidTabs().some(function (t) { return hasValue(t, "Payment ID", entry.paymentId); })) {
      return { ok: true, duplicate: true };
    }
    match = findPendingPayment(entry.email, entry.phone);
    if (match) {
      sh = match.sheet; row = match.row;
      entry.dates = match.dates; entry.times = match.times;
      if (match.firstName) entry.firstName = match.firstName;
      setByHeading(sh, row, "Paid/Free?", "PAID");
      setByHeading(sh, row, "Timestamp", ts);                // emails from now on, like a new registration
      setByHeading(sh, row, "Payment ID", entry.paymentId);
      setByHeading(sh, row, "Status", "Paid");
      if (!match.country) setByHeading(sh, row, "Country", paidCountry(entry.phone));
      sh.getRange(row, 1, 1, headings(sh).length).setBackground(null);   // no longer grey
    } else {
      fallback = nextPaidBatch();
      var batch = fallback ? { tab: fallback.tab, dates: fallback.dates, times: fallback.time }
                           : { tab: tabFor(SETTINGS.PAID_BATCH_KEY), dates: "", times: "" };
      entry.dates = batch.dates; entry.times = batch.times;
      sh = getTab(batch.tab);
      row = appendByHeading(sh, {
        "Bootcamp dates": entry.dates, "Bootcamp time": entry.times, "Paid/Free?": "PAID", "Timestamp": ts,
        "First name": fullName, "Email": entry.email, "Phone": entry.phone,
        "Page": "Paid bootcamp", "Status": "Paid", "Payment ID": entry.paymentId,
        "Country": paidCountry(entry.phone)                  // Razorpay doesn't ask; taken from the phone code
      });
    }
  } finally {
    lock.releaseLock();
  }
  if (!match) {
    notifyAdmin("Paid buyer not matched to a batch choice: " + fullName,
      fullName + " <" + entry.email + ">, " + entry.phone + " paid (" + (entry.paymentId || "no payment ID") + "), but no \"Payment pending\" " +
      "row from the paid page's form has that email or phone.\n\n" +
      (fallback ? "Booked into the next evening batch: " + fallback.dates + " (" + sh.getName() + " tab, row " + row + ")."
                : "There's no evening row in the Settings tab, so the row has no dates. Add the dates to row " + row + " of the " + sh.getName() + " tab.") +
      "\n\nIf they wanted a different batch, click their row and use Bootcamp → Move to another batch.");
  }

  var status = "Paid";
  var emailed = SETTINGS.SEND_EMAIL && sendConfirmation(entry);
  if (SETTINGS.SEND_EMAIL) status += emailed ? " · email sent" : " · email NOT sent";
  if (SETTINGS.SEND_WHATSAPP) {
    var wa = sendWhatsApp(entry);
    if (wa) status += wa.ok ? " · WhatsApp sent" : " · WhatsApp NOT sent";
  }
  setByHeading(sh, row, "Status", status);
  if (emailed) setByHeading(sh, row, "Emails sent", "1");
  onNewRegistration(ts);
  return { ok: true };
}

function paidTabs() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), out = [];
  Object.keys(SETTINGS.TABS).forEach(function (k) { var t = ss.getSheetByName(SETTINGS.TABS[k]); if (t) out.push(t); });
  return out;
}

/** The newest "Payment pending" row (from the paid page's form) with this email, or else this phone number. */
function findPendingPayment(email, phone) {
  var digits = function (x) { return String(x || "").replace(/\D/g, "").slice(-10); };
  var want = digits(phone), oldest = Date.now() - SETTINGS.PAID_MATCH_DAYS * 864e5, best = { email: null, phone: null };
  paidTabs().forEach(function (sh) {
    if (sh.getLastRow() < 2) return;
    var head = headings(sh), c = function (h) { return head.indexOf(h); };
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, head.length).getValues();
    vals.forEach(function (v, i) {
      if (!/payment pending/i.test(String(v[c("Status")]))) return;
      var t = v[c("Timestamp")] instanceof Date ? v[c("Timestamp")].getTime() : 0;
      if (t && t < oldest) return;
      var hit = { sheet: sh, row: i + 2, t: t, dates: String(v[c("Bootcamp dates")]).trim(), times: String(v[c("Bootcamp time")]).trim(),
                  firstName: firstNameOf(String(v[c("First name")]).trim()), country: c("Country") >= 0 ? String(v[c("Country")]).trim() : "" };
      var kind = String(v[c("Email")]).trim().toLowerCase() === email ? "email"
               : want.length >= 7 && digits(v[c("Phone")]) === want ? "phone" : "";
      if (kind && (!best[kind] || t >= best[kind].t)) best[kind] = hit;
    });
  });
  return best.email || best.phone;
}

/** The paid batch that starts first among PAID_FALLBACK_KEYS (each key's newest Settings row = what the page shows). */
function nextPaidBatch() {
  var rows = (SETTINGS.PAID_FALLBACK_KEYS || [SETTINGS.PAID_BATCH_KEY]).map(latestBatch).filter(Boolean);
  return rows.sort(function (a, b) { return a.day1 - b.day1; })[0] || null;
}

/**
 * Run this once (select "makePaidSecret", click Run). It creates a random secret, saves it in
 * Script Properties as PAID_SECRET and shows it in the log so you can paste it into Pabbly.
 * Running it again makes a NEW secret, and Pabbly must then be updated too.
 */
function makePaidSecret() {
  var secret = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "").slice(0, 8);
  PropertiesService.getScriptProperties().setProperty("PAID_SECRET", secret);
  console.log("Saved. Paste this into the Pabbly step as the value of \"secret\": " + secret);
}

/**
 * Run this from the editor to try a paid registration without paying
 * (select "testPaidRegistration", click Run). It adds a row marked PAID to the
 * paid batch tab, emails YOU and sends the WhatsApp to WHATSAPP_TEST_NUMBER.
 */
function testPaidRegistration() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty("PAID_SECRET")) { console.log("Add PAID_SECRET in Script Properties first."); return; }
  var r = handlePaid({
    secret: props.getProperty("PAID_SECRET"), name: "Hemant Test", email: Session.getActiveUser().getEmail(),
    phone: SETTINGS.WHATSAPP_TEST_NUMBER || "", payment_id: "test_" + new Date().getTime()
  });
  console.log(r.ok ? "Done. Check the " + tabFor(SETTINGS.PAID_BATCH_KEY) + " tab, your inbox and WhatsApp." : "Didn't work: " + r.error);
}

/** Opening the web-app link: the unsubscribe link (see reminders.gs), otherwise a "running" check. */
function doGet(e) {
  if (e && e.parameter && e.parameter.unsub) return handleUnsubscribe(e.parameter);
  return ContentService.createTextOutput("Bootcamp registration receiver is running.");
}

/** Sends the confirmation email. Returns true if it was sent. */
function sendConfirmation(entry) {
  try {
    if (MailApp.getRemainingDailyQuota() < 1) return false;
    var p = function (html) { return '<p style="margin:0 0 14px">' + html + "</p>"; };
    var joinHtml = SETTINGS.ZOOM_LINK
      ? '<a href="' + esc(SETTINGS.ZOOM_LINK) + '">' + esc(SETTINGS.ZOOM_LINK) + "</a>"
      : "<em>Will be shared as we get closer to the bootcamp</em>";
    var joinText = SETTINGS.ZOOM_LINK || "Will be shared as we get closer to the bootcamp";
    var wa = SETTINGS.WHATSAPP_LINK;
    var supportWa = String(SETTINGS.SUPPORT_WHATSAPP || "").replace(/\D/g, "");
    var queriesHtml = "For any queries or concerns, email " +
      '<a href="mailto:support@hemantsajwan.com">support@hemantsajwan.com</a>' +
      (supportWa ? ' or WhatsApp me at <a href="https://wa.me/' + supportWa + '">+' + supportWa + "</a>" : "") + ".";
    var queriesText = "For any queries or concerns, email support@hemantsajwan.com" +
      (supportWa ? " or WhatsApp me at https://wa.me/" + supportWa : "") + ".";
    var html =
      '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#0d1b2a;max-width:560px">' +
      p("Hi " + esc(entry.firstName) + ",") +
      (entry.moved
        ? p("As requested, you’ve been moved to a new batch of the <strong>2-Day CISSP Accelerator - Domain 1 Bootcamp</strong>. Here are your new dates.")
        : p("Congratulations on signing up, and welcome to the <strong>2-Day CISSP Accelerator - Domain 1 Bootcamp</strong>!") +
          p("You’ve made a smart move toward crushing your CISSP goals, and I’m here to help you do it with clarity, confidence, and speed.")) +
      p("<strong>🗓️ Bootcamp Schedule:</strong>") +
      '<table style="border-collapse:collapse;margin:0 0 14px;background:#eef2f7;border-left:4px solid #FFD401">' +
      row("Dates:", esc(entry.dates)) + row("Time:", esc(entry.times)) + row("Join Link:", joinHtml) +
      "</table>" +
      p("You’ll get 2 days of focused, high-impact training covering the Domain 1 of CISSP designed to simplify complex concepts and accelerate your exam prep.") +
      p("<strong>📬 What’s next?</strong>") +
      p("Join our whatsapp community to get useful updates and resources:<br>" +
        '<a href="' + esc(wa) + '">' + esc(wa.replace(/^https?:\/\//, "")) + "</a>") +
      p("You’ll receive reminders and joining link before each session. Block your calendar so that you don't miss out.") +
      p(queriesHtml) +
      p("And in case this email landed in your spam or promotions or junk folder, please mark it as “Not Spam/Promotion/Junk”, so you don’t miss such emails the next time.") +
      p("Get ready to:<br>✅ Simplify your CISSP strategy<br>✅ Avoid overwhelm with a structured plan<br>✅ Understand the concepts so they stick longer") +
      p("This isn’t another generic training. It’s a fast-track to getting CISSP-ready, minus the stress.") +
      p("Excited to see you in the sessions,<br><br>Hemant") +
      "</div>";
    var plain = [
      "Hi " + entry.firstName + ",",
      entry.moved
        ? "As requested, you’ve been moved to a new batch of the 2-Day CISSP Accelerator - Domain 1 Bootcamp. Here are your new dates."
        : "Congratulations on signing up, and welcome to the 2-Day CISSP Accelerator - Domain 1 Bootcamp!\n\n" +
          "You’ve made a smart move toward crushing your CISSP goals, and I’m here to help you do it with clarity, confidence, and speed.",
      "🗓️ Bootcamp Schedule:\nDates: " + (entry.dates || "") + "\nTime: " + (entry.times || "") + "\nJoin Link: " + joinText,
      "You’ll get 2 days of focused, high-impact training covering the Domain 1 of CISSP designed to simplify complex concepts and accelerate your exam prep.",
      "📬 What’s next?",
      "Join our whatsapp community to get useful updates and resources:\n" + wa,
      "You’ll receive reminders and joining link before each session. Block your calendar so that you don't miss out.",
      queriesText,
      "And in case this email landed in your spam or promotions or junk folder, please mark it as “Not Spam/Promotion/Junk”, so you don’t miss such emails the next time.",
      "Get ready to:\n✅ Simplify your CISSP strategy\n✅ Avoid overwhelm with a structured plan\n✅ Understand the concepts so they stick longer",
      "This isn’t another generic training. It’s a fast-track to getting CISSP-ready, minus the stress.",
      "Excited to see you in the sessions,\n\nHemant"
    ].join("\n\n");
    deliver(entry.email, entry.moved ? SETTINGS.MOVED_SUBJECT : SETTINGS.EMAIL_SUBJECT, plain, html);   // from support@ (see reminders.gs)
    return true;
  } catch (err) {
    console.error("Email failed: " + err);
    return false;
  }
}

/**
 * Sends the WhatsApp template message.
 * Returns null when WhatsApp isn't set up yet, otherwise { ok: true/false, detail: "..." }.
 */
function sendWhatsApp(entry) {
  return sendWhatsAppTemplate(entry.phone, SETTINGS.WHATSAPP_TEMPLATE,
    SETTINGS.WHATSAPP_PARAMS.map(function (key) { return entry[key]; }));
}

/** Sends one approved template to a phone number, filling {{1}}, {{2}} … with values. null = WhatsApp not set up. */
function sendWhatsAppTemplate(phone, templateName, values) {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty("WHATSAPP_TOKEN");
  var phoneId = props.getProperty("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !phoneId) return null;
  var to = String(phone || "").replace(/\D/g, "");               // "+91 98765 43210" -> "919876543210"
  if (to.length < 8) return { ok: false, detail: "phone number too short" };
  var params = (values || []).map(function (v) {
    // template values may not contain line breaks or long runs of spaces
    var text = String(v || "-").replace(/\s+/g, " ").trim() || "-";
    return { type: "text", text: text };
  });
  var template = { name: templateName, language: { code: SETTINGS.WHATSAPP_LANGUAGE } };
  if (params.length) template.components = [{ type: "body", parameters: params }];
  try {
    var res = UrlFetchApp.fetch(
      "https://graph.facebook.com/" + SETTINGS.GRAPH_API_VERSION + "/" + encodeURIComponent(phoneId) + "/messages", {
        method: "post",
        contentType: "application/json",
        headers: { Authorization: "Bearer " + token },
        payload: JSON.stringify({ messaging_product: "whatsapp", to: to, type: "template", template: template }),
        muteHttpExceptions: true
      });
    var code = res.getResponseCode();
    var body = res.getContentText();
    if (code >= 200 && code < 300) return { ok: true, detail: body };
    console.error("WhatsApp failed (" + code + "): " + body);
    return { ok: false, detail: code + " " + body };
  } catch (err) {
    console.error("WhatsApp failed: " + err);
    return { ok: false, detail: String(err) };
  }
}

/**
 * Run this after adding WHATSAPP_TOKEN in Project Settings → Script Properties
 * (select "findPhoneNumberId" at the top, click Run). It lists the WhatsApp numbers
 * the token can use, with their Phone number IDs. Sends nothing.
 */
function findPhoneNumberId() {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty("WHATSAPP_TOKEN");
  if (!token) { console.log("Add WHATSAPP_TOKEN in Project Settings → Script Properties first."); return; }
  var base = "https://graph.facebook.com/" + SETTINGS.GRAPH_API_VERSION;
  var get = function (url) {
    var res = UrlFetchApp.fetch(url, { headers: { Authorization: "Bearer " + token }, muteHttpExceptions: true });
    return JSON.parse(res.getContentText() || "{}");
  };
  // which WhatsApp accounts the token was given (or WHATSAPP_BUSINESS_ACCOUNT_ID, if set)
  var accounts = [];
  var own = props.getProperty("WHATSAPP_BUSINESS_ACCOUNT_ID");
  if (own) accounts.push(own);
  else {
    var info = get(base + "/debug_token?input_token=" + encodeURIComponent(token));
    if (info.error) { console.log("Meta replied: " + info.error.message); return; }
    var scopes = (info.data && info.data.scopes) || [];
    console.log("Token permissions: " + (scopes.join(", ") || "none"));
    if (scopes.indexOf("whatsapp_business_messaging") === -1) {
      console.log("The token is missing whatsapp_business_messaging. Make a new token and tick it (step 4C).");
      return;
    }
    ((info.data && info.data.granular_scopes) || []).forEach(function (sc) {
      if (/^whatsapp_business_/.test(sc.permission)) (sc.target_ids || []).forEach(function (id) {
        if (accounts.indexOf(id) === -1) accounts.push(id);
      });
    });
  }
  if (!accounts.length) {
    console.log("Meta didn't say which WhatsApp account this token is for. Add your WhatsApp account ID as the script property " +
      "WHATSAPP_BUSINESS_ACCOUNT_ID (Business settings → Accounts → WhatsApp accounts → your account → ID), then run this again.");
    return;
  }
  accounts.forEach(function (acc) {
    var list = get(base + "/" + acc + "/phone_numbers?fields=id,display_phone_number,verified_name");
    if (list.error) {
      console.log("WhatsApp account " + acc + ": " + list.error.message +
        " (check that this WhatsApp account is assigned to the system user with full control, step 4B, then make a new token)");
      return;
    }
    if (!(list.data || []).length) console.log("WhatsApp account " + acc + " has no phone numbers. Is this the right account ID?");
    (list.data || []).forEach(function (n) {
      console.log(n.display_phone_number + " (" + n.verified_name + ")  →  Phone number ID: " + n.id);
    });
  });
}

/**
 * Run this once when setting up the reply notifications (Pabbly): select
 * "connectRepliesToApp" at the top and click Run. It tells your WhatsApp account to send
 * incoming messages to the "Bootcamp sheet" app, whose webhook then forwards them to Pabbly.
 * Needs WHATSAPP_TOKEN and WHATSAPP_BUSINESS_ACCOUNT_ID in Script Properties. Sends no message.
 * Other connected apps (e.g. a whitelabel) keep receiving messages as before.
 */
function connectRepliesToApp() {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty("WHATSAPP_TOKEN");
  var waba = props.getProperty("WHATSAPP_BUSINESS_ACCOUNT_ID");
  if (!token || !waba) { console.log("Add WHATSAPP_TOKEN and WHATSAPP_BUSINESS_ACCOUNT_ID in Script Properties first."); return; }
  var url = "https://graph.facebook.com/" + SETTINGS.GRAPH_API_VERSION + "/" + encodeURIComponent(waba) + "/subscribed_apps";
  var opts = { headers: { Authorization: "Bearer " + token }, muteHttpExceptions: true };
  var res = UrlFetchApp.fetch(url, Object.assign({ method: "post" }, opts));
  console.log(res.getResponseCode() < 300 ? "Done. Meta replied: " + res.getContentText()
                                          : "Didn't work. Meta replied: " + res.getContentText());
  var list = JSON.parse(UrlFetchApp.fetch(url, opts).getContentText() || "{}");
  ((list && list.data) || []).forEach(function (a) {
    var app = a.whatsapp_business_api_data || {};
    console.log("Connected app: " + (app.name || "?") + " (" + (app.id || "?") + ")");
  });
}

/**
 * Run this from the editor after adding the WhatsApp keys (select "testWhatsApp", click Run).
 * Sends the template to WHATSAPP_TEST_NUMBER only, with sample details, and shows Meta's answer.
 */
function testWhatsApp() {
  if (!SETTINGS.WHATSAPP_TEST_NUMBER) { console.log("Put your number in WHATSAPP_TEST_NUMBER first."); return; }
  var r = sendWhatsApp({
    firstName: "Hemant (test)", phone: SETTINGS.WHATSAPP_TEST_NUMBER,
    dates: "14th & 15th Oct 2026 (Wed–Thu)", times: "7:30 PM IST (India)", mode: "Online (English)", email: "test"
  });
  if (!r) console.log("WhatsApp is not set up: add WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID in Project Settings → Script Properties.");
  else console.log((r.ok ? "Sent. " : "NOT sent. ") + "Meta replied: " + r.detail);
}

/**
 * Run this once from the editor (select "testSetup" at the top, click Run).
 * It creates the tab and emails a sample confirmation to YOUR OWN address,
 * so you can check how it looks. Nothing is sent to anyone else.
 */
function testSetup() {
  setupTabs();
  var me = Session.getActiveUser().getEmail();
  var ok = sendConfirmation({
    firstName: "Hemant (test)", email: me, dates: "14th & 15th Oct 2026 (Wed–Thu)",
    times: "7:30 PM IST (India)", mode: "Online (English)", challenges: "Test"
  });
  console.log(ok ? "Test email sent to " + me : "Test email could not be sent");
}

/**
 * Run this once from the editor (select "setupTabs" at the top, click Run).
 * Renames the old "Bootcamp Registrations" tab to the morning tab (rows kept),
 * creates any batch tab that is missing, and puts the columns of every batch tab
 * in the COLUMNS order (existing rows move with their columns). Sends no email.
 */
function setupTabs() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var old = ss.getSheetByName("Bootcamp Registrations");
  if (old && !ss.getSheetByName(SETTINGS.DEFAULT_TAB)) old.setName(SETTINGS.DEFAULT_TAB);
  Object.keys(SETTINGS.TABS).forEach(function (k) {
    var sh = getTab(SETTINGS.TABS[k]);
    var att = headings(sh).indexOf("Attended") + 1;          // the old single column: its ticks become Day 1
    if (att && headings(sh).indexOf("Attendance Day 1") === -1) sh.getRange(1, att).setValue("Attendance Day 1");
    addMissingHeadings(sh);
    orderColumns(sh);
    removeEmptyRows(sh);                   // rows with nothing but FREE / empty tick boxes (from an earlier version)
    fillBlank(sh, "Paid/Free?", "FREE");   // rows from before this column existed were free sign-ups
    var sent = headings(sh).indexOf("Emails sent") + 1;   // keep "1, 2, 3" as text (Sheets may read it as a date)
    if (sent > 0) sh.getRange(1, sent, sh.getMaxRows(), 1).setNumberFormat("@");
    fillPaidCountries(sh);
    prepareTrackingColumns(sh);                           // tick boxes, and the counts in the yellow rows
  });
  console.log("Tabs ready: " + Object.keys(SETTINGS.TABS).map(function (k) { return SETTINGS.TABS[k]; }).join(", "));
}

// ---------------- helpers ----------------
function tabFor(batch) { ensureFiveBatches(); return SETTINGS.TABS[batch] || SETTINGS.DEFAULT_TAB; }
var PENDING_GREY = "#ECEFF1";   // "Payment pending" rows (paid page form filled in, not paid yet)
function getTab(name) {
  ensureFiveBatches();                     // old tab names are renamed first, so no empty duplicate is made
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(COLUMNS);
    sh.getRange(1, 1, 1, COLUMNS.length).setFontWeight("bold").setBackground("#004AAD").setFontColor("#ffffff");
    sh.setFrozenRows(1);
    var ts = COLUMNS.indexOf("Timestamp") + 1;
    sh.getRange(1, ts, sh.getMaxRows(), 1).setNumberFormat("dd mmm yyyy, hh:mm");
    sh.getRange(1, COLUMNS.indexOf("Emails sent") + 1, sh.getMaxRows(), 1).setNumberFormat("@");
    prepareTrackingColumns(sh);
  }
  return sh;
}
function headings(sh) {
  var n = sh.getLastColumn();
  return n ? sh.getRange(1, 1, 1, n).getValues()[0].map(function (h) { return String(h).trim(); }) : [];
}
/**
 * Writes a row just below the last row with real data and returns its number. Empty tick boxes (FALSE) don't
 * count as data, so rows you add at the bottom (Sheets copies the tick boxes into them) are filled in order.
 */
function writeRow(sh, values) {
  // the user lock (everything runs as the sheet owner), not the script lock the email run holds while sending
  var lock = LockService.getUserLock(), mine = !lock.hasLock();
  if (mine) lock.waitLock(120000);                                  // two writers never pick the same row
  try { return writeRowNow(sh, values); } finally { if (mine) lock.releaseLock(); }
}
function writeRowNow(sh, values) {
  var last = sh.getLastRow(), row = 2;
  if (last >= 2) {
    var vals = sh.getRange(1, 1, last, Math.max(sh.getLastColumn(), values.length)).getValues();
    for (var i = vals.length - 1; i > 0; i--) {
      if (vals[i].some(function (x) { return x !== "" && x !== false; })) { row = i + 2; break; }
    }
  }
  if (row > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), row - sh.getMaxRows());
  sh.getRange(row, 1, 1, values.length).setValues([values]);
  return row;
}
// Adds one row, putting each value under its heading. A missing heading is added at the end.
function appendByHeading(sh, values) {
  var head = headings(sh);
  Object.keys(values).forEach(function (h) {
    if (head.indexOf(h) === -1) {
      head.push(h);
      sh.getRange(1, head.length).setValue(h).setFontWeight("bold").setBackground("#004AAD").setFontColor("#ffffff");
    }
  });
  var row = writeRow(sh, head.map(function (h) { return h in values ? safeCell(values[h]) : ""; })), tick = SpreadsheetApp.newDataValidation().requireCheckbox().build();
  TICK_COLUMNS.forEach(function (h) {                           // tick boxes on this row only
    var c = head.indexOf(h) + 1;
    if (c) sh.getRange(row, c).setDataValidation(tick);
  });
  return row;
}
function addMissingHeadings(sh) {
  var head = headings(sh);
  COLUMNS.forEach(function (h, i) {
    if (head.indexOf(h) === -1) {
      head.push(h);
      sh.getRange(1, head.length).setValue(h).setFontWeight("bold").setBackground("#004AAD").setFontColor("#ffffff");
      var after = i > 0 ? head.indexOf(COLUMNS[i - 1]) + 1 : 0;      // a new column goes next to the one before it
      if (after > 0 && after < head.length - 1) {
        sh.moveColumns(sh.getRange(1, head.length, sh.getMaxRows(), 1), after + 1);
        head = headings(sh);
      }
    }
  });
}
function setByHeading(sh, row, heading, value) {
  var col = headings(sh).indexOf(heading) + 1;
  if (col > 0) sh.getRange(row, col).setValue(safeCell(value));
}
function hasValue(sh, heading, value) {
  var col = headings(sh).indexOf(heading) + 1;
  var last = sh.getLastRow();
  if (col < 1 || last < 2) return false;
  return sh.getRange(2, col, last - 1, 1).getValues().some(function (r) { return String(r[0]) === value; });
}
// puts value into every empty cell of that column on rows that have data
function fillBlank(sh, heading, value) {
  var col = headings(sh).indexOf(heading) + 1;
  var last = sh.getLastRow();
  if (col < 1 || last < 2) return;
  var cEmail = headings(sh).indexOf("Email") + 1;
  var range = sh.getRange(2, col, last - 1, 1), emails = sh.getRange(2, cEmail || 1, last - 1, 1).getValues();
  range.setValues(range.getValues().map(function (r, i) {
    return [r[0] === "" && cEmail && String(emails[i][0]).trim() ? value : r[0]];   // only rows with a registration
  }));
}
// Moves columns (with their data) so the headings follow the COLUMNS order.
function orderColumns(sh) {
  COLUMNS.forEach(function (name, i) {
    var at = headings(sh).indexOf(name) + 1;
    if (at > 0 && at !== i + 1) sh.moveColumns(sh.getRange(1, at, sh.getMaxRows(), 1), i + 1);
  });
}
/**
 * Deletes rows that hold "FREE" and otherwise only empty tick boxes (FALSE) or blanks, e.g. the ones an earlier version
 * created down to row 1000. Rows with anything else in them are kept (and move up).
 */
function removeEmptyRows(sh) {
  var last = sh.getLastRow(), width = sh.getLastColumn();
  if (last < 2 || width < 1) return;
  var vals = sh.getRange(2, 1, last - 1, width).getValues();
  var empty = function (v) {                                   // only "FREE" + empty tick boxes; blank rows you add stay
    return v.indexOf("FREE") !== -1 && v.every(function (x) { return x === "" || x === false || x === "FREE" || String(x) === "FALSE"; });
  };
  for (var i = vals.length - 1; i >= 0; ) {
    if (!empty(vals[i])) { i--; continue; }
    var end = i;
    while (i >= 0 && empty(vals[i])) i--;
    var count = end - i, start = i + 3;                       // sheet row of the first empty row in this block
    if (start + count - 1 >= sh.getMaxRows() && start === 2) { sh.getRange(2, 1, count, width).clearContent().clearDataValidations(); continue; }
    sh.deleteRows(start, count);
  }
}

/**
 * Adds next week's batch row if it's due, but only when the email run isn't busy (it holds the script lock while
 * sending, sometimes for minutes). If it is busy, that run adds the row itself, so nothing waits on it.
 */
function addNextBatchesIfFree() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try { addNextBatches(); } finally { lock.releaseLock(); }
}

/** Country for a paid buyer from their phone's dialling code ("" if it can't tell). */
function paidCountry(phone) {
  var c = countryFromPhone(phone);
  return c === "Not given" || c === "Other" ? "" : c;
}
// Paid rows from before the Country was filled in: fill it from the phone code
function fillPaidCountries(sh) {
  var head = headings(sh), last = sh.getLastRow();
  var cc = head.indexOf("Country"), cp = head.indexOf("Phone"), cpaid = head.indexOf("Paid/Free?");
  if (last < 2 || cc < 0 || cp < 0 || cpaid < 0) return;
  var vals = sh.getRange(2, 1, last - 1, head.length).getValues();
  vals.forEach(function (v, i) {
    if (String(v[cpaid]).toUpperCase() === "PAID" && !String(v[cc]).trim() && paidCountry(v[cp])) {
      sh.getRange(i + 2, cc + 1).setValue(paidCountry(v[cp]));
    }
  });
}

/** "Dr. Rajesh Kumar" → "Rajesh", "K. Srinivas" → "Srinivas", "Priya" → "Priya" (for greetings). */
function firstNameOf(name) {
  var words = String(name || "").trim().split(/\s+/).filter(String);
  var TITLES = /^(mr|mrs|ms|miss|dr|er|prof|sir)\.?$/i;
  while (words.length > 1 && (TITLES.test(words[0]) || /^[A-Za-z]\.?$/.test(words[0]))) words.shift();
  return words[0] || "";
}
function clean(v, max) { return String(v || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max); }
// stop text like "=..." or "+91..." being treated as a spreadsheet formula
function safeCell(v) { return typeof v === "string" && /^[=+\-@]/.test(v) ? "'" + v : v; }
function esc(s) {
  return String(s || "").replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
// value must already be HTML-safe (use esc() on user text)
function row(label, valueHtml) {
  return '<tr><td style="padding:6px 14px;font-weight:bold;vertical-align:top">' + label +
    '</td><td style="padding:6px 14px">' + valueHtml + "</td></tr>";
}
function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
