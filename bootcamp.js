/* Shared script for the new bootcamp pages */

// Bootcamp dates: worked out from window.BOOTCAMP (the top of each page). Each batch moves to the next week's
// dates by itself, 8 hours before its Day 1 starts. The Google Sheet script adds the next week's row to the
// Settings tab at the same time, with the dates written the same way.
//
// 5 batches a week: BOOTCAMP.slots = this page's weekday batches ({ batch, day1 }), BOOTCAMP.weekend = the
// weekend batch. People choose between the next weekday batch (whichever starts first) and the weekend batch;
// the sooner of the two comes first ("Next batch") and is chosen unless the visitor picks the other.
// The chosen one fills BOOTCAMP.dates / times / batch, which the form sends. Older pages: BOOTCAMP.day1 only.
var SWITCH_HOURS_BEFORE = 8;
var IST_MS = 5.5 * 3600e3, DAY_MS = 864e5;
function rollDay1(text) {                          // "2026-12-16 19:30" (India time) → the next start not yet switched
  var m = String(text || "").match(/^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)$/);
  if (!m) return 0;
  var day1 = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) - IST_MS;
  while (Date.now() >= day1 - SWITCH_HOURS_BEFORE * 3600e3) day1 += 7 * DAY_MS;
  return day1;
}
var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
var WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function dayOf(d) {
  var n = d.getUTCDate(), t = n % 10, teen = n > 10 && n < 14;
  return n + (teen ? "th" : t === 1 ? "st" : t === 2 ? "nd" : t === 3 ? "rd" : "th");
}
function datesText(day1) {                         // e.g. "9th & 10th Nov 2026 (Mon–Tue)"
  var d1 = new Date(day1 + IST_MS), d2 = new Date(day1 + DAY_MS + IST_MS);   // read in India time with getUTC…
  var sameYear = d1.getUTCFullYear() === d2.getUTCFullYear();
  var first = dayOf(d1) + (sameYear && d1.getUTCMonth() === d2.getUTCMonth() ? "" :
    " " + MONTHS[d1.getUTCMonth()] + (sameYear ? "" : " " + d1.getUTCFullYear()));
  return first + " & " + dayOf(d2) + " " + MONTHS[d2.getUTCMonth()] + " " + d2.getUTCFullYear() +
    " (" + WEEKDAYS[d1.getUTCDay()] + "–" + WEEKDAYS[d2.getUTCDay()] + ")";
}
function bootcampDates() {
  var info = window.BOOTCAMP;
  if (!info) return;
  var zones = info.zones || [];
  if (info.slots) {
    var next = info.slots.map(function (x) { return { batch: x.batch, day1: rollDay1(x.day1), kind: "weekday" }; })
      .filter(function (x) { return x.day1; }).sort(function (a, b) { return a.day1 - b.day1; })[0];
    var opts = next ? [next] : [];
    var w = info.weekend && rollDay1(info.weekend.day1);
    if (w) opts.push({ batch: info.weekend.batch, day1: w, kind: "weekend" });
    opts.forEach(function (o) {
      o.dates = datesText(o.day1);
      o.times = zones.map(function (z) { return zoneTime(o.day1, z); });
    });
    opts.sort(function (a, b) { return a.day1 - b.day1; });       // sooner batch first
    info.options = opts;
    var picked = -1;                                               // keep the visitor's pick (by batch) if dates roll on
    opts.forEach(function (x, i) { if (x.batch === info.chosen) picked = i; });
    info.choice = picked >= 0 ? picked : 0;
    var o = opts[info.choice];
    if (o) { info.dates = o.dates; info.times = o.times; info.batch = o.batch; }
    return;
  }
  var day1 = rollDay1(info.day1);
  if (!day1) return;                               // no day1: the page shows info.dates as typed
  info.dates = datesText(day1);
  if (info.zones) info.times = zones.map(function (z) { return zoneTime(day1, z); });
}

// "6:30 PM NZDT (New Zealand)": the Day 1 start in a time zone, with daylight saving worked out for that date.
// z = { tz: "Pacific/Auckland", label: "New Zealand", abbr: ["NZST", "NZDT"] } (standard, daylight); no abbr = none shown.
function zoneTime(ms, z) {
  var offset = function (t) {                                      // minutes ahead of UTC in that zone at time t
    var p = {};
    new Intl.DateTimeFormat("en-US", { timeZone: z.tz, hourCycle: "h23", year: "numeric", month: "numeric",
      day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(new Date(t)).forEach(function (x) { p[x.type] = +x.value; });
    return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - t) / 60000);
  };
  var off = offset(ms), y = new Date(ms).getUTCFullYear();
  var std = Math.min(offset(Date.UTC(y, 0, 1)), offset(Date.UTC(y, 6, 1)));
  var local = new Date(ms + off * 60000), h = local.getUTCHours(), m = local.getUTCMinutes();
  var time = ((h % 12) || 12) + (m ? ":" + (m < 10 ? "0" : "") + m : "") + (h < 12 ? " AM" : " PM");
  var abbr = z.abbr ? z.abbr[off > std && z.abbr[1] ? 1 : 0] : "";
  return time + (abbr ? " " + abbr : "") + " (" + z.label + ")";
}
bootcampDates();

// A page for several regions (BOOTCAMP.regions, e.g. the weekend page /we/) shows and sends only the visitor's
// region's times: from the country picked for their phone number (form), else from their device's time zone.
// Shown: nobody matched = all zones. Sent (their emails): nobody matched = India time only.
// regions: { name: { countries: ["IN"], tz: ["Asia/Kolkata"], zones: ["Asia/Kolkata", ...] (zone tz, in order) } }
function regionZones(info, iso) {                  // indexes into info.zones, in the region's order; null = no match
  if (!info.regions || !info.zones) return null;
  var tz = "";
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
  var names = Object.keys(info.regions), pick = "";
  names.forEach(function (n) { if (!pick && iso && info.regions[n].countries.indexOf(iso) >= 0) pick = n; });
  names.forEach(function (n) {
    if (!pick && info.regions[n].tz.some(function (z) { return z === tz || (z.slice(-1) === "/" && tz.indexOf(z) === 0); })) pick = n;
  });
  if (!pick) return null;
  var out = [];
  info.regions[pick].zones.forEach(function (ztz) {
    info.zones.forEach(function (z, j) { if (z.tz === ztz) out.push(j); });
  });
  return out.length ? out : null;
}
function shownZones(info) {                        // the zones shown on the page
  return regionZones(info, "") || (info.zones || []).map(function (z, j) { return j; });
}
function personTimes(info, iso) {                  // the times sent with the form
  var all = [].concat(info.times || []);
  if (!info.regions || !info.zones) return all;
  var idx = regionZones(info, iso);
  if (!idx) info.zones.forEach(function (z, j) { if (!idx && z.tz === "Asia/Kolkata") idx = [j]; });
  return idx ? idx.map(function (j) { return all[j]; }).filter(Boolean) : all;
}

// ---- the batch choice: cards under the video, the same choice at the top of the form, a summary in the bottom bar ----
function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
function nowrap(t) { return '<span class="nowrap">' + esc(t) + "</span>"; }
function datesHtml(dates) {                        // keeps "(Mon–Tue)" together
  var m = dates.match(/^(.*) (\(.*\))$/);
  return m ? esc(m[1]) + " " + nowrap(m[2]) : esc(dates);
}
function istTime(day1) { return zoneTime(day1, { tz: "Asia/Kolkata", label: "", abbr: ["IST"] }).replace(/ \(\)$/, ""); }
var BATCH_TAG = { weekday: "Weekday batch", weekend: "Weekend batch" };
function batchTag(o, i) {                          // the sooner one: "Next batch (Weekdays)" / "Next batch (Weekend)"
  return i === 0 ? "Next batch (" + (o.kind === "weekend" ? "Weekend" : "Weekdays") + ")" : BATCH_TAG[o.kind];
}
function chooseBatch(i) {
  var info = window.BOOTCAMP;
  if (!info || !info.options || !info.options[i]) return;
  info.chosen = info.options[i].batch;
  bootcampDates();
  renderBatchChoice();
  fillBootcamp();
}
function renderBatchChoice() {
  var info = window.BOOTCAMP;
  if (!info || !info.options) return;
  var opts = info.options, zones = info.zones || [];
  document.querySelectorAll("[data-batch-cards]").forEach(function (box) {
    box.innerHTML = opts.map(function (o, i) {
      var times = shownZones(info).map(function (j) { return o.times[j]; }).map(function (t) {
        var m = t.match(/^(.*?) (\(.*\))$/);
        return m ? "<b>" + esc(m[1]) + "</b> " + esc(m[2]) : esc(t);
      }).join("<br />");
      return '<button type="button" class="batch-card" data-choice="' + i + '" aria-pressed="' + (i === info.choice) + '">' +
        '<span class="bc-tick" aria-hidden="true"></span><span class="bc-tag">' + batchTag(o, i) + "</span>" +
        '<span class="bc-dates">' + datesHtml(o.dates) + '</span><span class="bc-times">' + times + "</span></button>";
    }).join("");
  });
  document.querySelectorAll("[data-batch-opts]").forEach(function (box) {
    box.innerHTML = opts.map(function (o, i) {
      var shown = shownZones(info);
      var short = zones.map(function (z, j) {
        if (z.short === "" || shown.indexOf(j) < 0) return "";
        var t = o.times[j].replace(/ \(.*\)$/, "").replace(/ [A-Z]{3,4}$/, "");      // "6:30 PM NZDT (New Zealand)" → "6:30 PM"
        return nowrap(t + " " + (z.short || z.label));
      }).filter(Boolean).join(" / ");
      return '<label class="reg-opt"><input type="radio" name="batch_choice" value="' + i + '"' + (i === info.choice ? " checked" : "") +
        " /><em>" + batchTag(o, i) + "</em><strong>" + datesHtml(o.dates) + "</strong>" + short + "</label>";
    }).join("");
  });
  document.querySelectorAll("[data-batch-summary]").forEach(function (box) {
    box.innerHTML = opts.map(function (o, i) {
      var d = o.dates.replace(/ \d{4} \(/, " (");                                   // "21st & 22nd Dec (Mon–Tue)"
      return '<span class="sticky-line"><b>' + (i === 0 ? "Next" : batchTag(o, i).replace(/ batch$/, "")) + ":</b> " + esc(d) + " · " + esc(istTime(o.day1)) + "</span>";
    }).join("");
  });
}
document.addEventListener("click", function (e) {
  var card = e.target.closest && e.target.closest("[data-choice]");
  if (card) chooseBatch(+card.getAttribute("data-choice"));
});
document.addEventListener("change", function (e) {
  if (e.target && e.target.name === "batch_choice") chooseBatch(+e.target.value);
});
renderBatchChoice();

// Paid page: the Razorpay page of the chosen batch (PAYMENT_URLS, else PAYMENT_URL), with the buyer's details
// filled in. Razorpay only fills in a 10-digit Indian number (no country code); other numbers are typed there.
function paymentLink(batch, name, email, dialCode, digits) {
  var base = (window.PAYMENT_URLS || {})[batch] || window.PAYMENT_URL;
  if (!base) return "";
  var q = ["name=" + encodeURIComponent(name), "email=" + encodeURIComponent(email)];
  if (String(dialCode) === "91" && /^\d{10}$/.test(digits || "")) q.push("phone=" + digits);
  return base + (base.indexOf("?") === -1 ? "?" : "&") + q.join("&");
}

// Registration pop-up: every "Register Now" button opens the form
(function () {
  var modal = document.getElementById("register-form");
  if (!modal) {
    // pages without the pop-up: buttons go straight to the payment link
    if (window.PAYMENT_URL) {
      document.querySelectorAll("[data-register]").forEach(function (el) { el.href = window.PAYMENT_URL; });
    }
    return;
  }
  var form = modal.querySelector("form");
  var status = modal.querySelector(".reg-status");
  var submit = modal.querySelector(".reg-submit");

  function open(e) {
    e.preventDefault();
    showStep("form");
    if (typeof modal.showModal === "function") modal.showModal(); else modal.setAttribute("open", "");
    form.querySelector("input[name=first_name]").focus();
  }
  function close() { if (modal.close) modal.close(); else modal.removeAttribute("open"); }
  function showStep(name) {
    modal.querySelectorAll(".reg-step").forEach(function (s) { s.hidden = s.getAttribute("data-step") !== name; });
  }

  document.querySelectorAll("[data-register]").forEach(function (el) { el.addEventListener("click", open); });
  modal.querySelectorAll("[data-close]").forEach(function (el) { el.addEventListener("click", close); });
  // clicking the dark area outside the form closes it
  modal.addEventListener("click", function (e) { if (e.target === modal) close(); });

  // ---- phone: country dropdown + number box ----
  var select = form.elements.country_iso;
  var numberBox = form.elements.phone_number;
  var countries = window.PHONE_COUNTRIES || [];
  var byIso = {};
  countries.forEach(function (c) { byIso[c[0]] = c; });
  var POPULAR = ["IN", "AE", "AU", "NZ", "US", "CA", "GB", "SG", "SA", "QA"];

  function flag(iso) {   // turns "IN" into the 🇮🇳 flag emoji
    return String.fromCodePoint.apply(null, iso.split("").map(function (ch) { return 127397 + ch.charCodeAt(0); }));
  }
  function addGroup(label, list) {
    var group = document.createElement("optgroup");
    group.label = label;
    list.forEach(function (c) {
      if (!c) return;
      var o = document.createElement("option");
      o.value = c[0];
      o.textContent = flag(c[0]) + "  " + c[1] + " (+" + c[2] + ")";
      group.appendChild(o);
    });
    select.appendChild(group);
  }
  addGroup("Popular", POPULAR.map(function (iso) { return byIso[iso]; }));
  addGroup("All countries", countries);

  // pre-select the likely country from the device's time zone (nothing is sent anywhere)
  var guess = "IN";
  try {
    var zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    var cc = (window.TIMEZONE_COUNTRY || {})[zone];
    if (cc && byIso[cc]) guess = cc;
  } catch (err) { /* keep India */ }
  select.value = guess;

  function updateCountry() {
    var c = byIso[select.value];
    if (!c) return;
    modal.querySelector("[data-flag]").textContent = flag(c[0]);
    modal.querySelector("[data-dial]").textContent = "+" + c[2];
    numberBox.placeholder = c[5] || "";
  }
  select.addEventListener("change", function () {
    updateCountry();
    if (numberBox.closest(".reg-field").classList.contains("invalid")) check(numberBox);
  });
  updateCountry();

  // returns the number's digits (without country code or leading 0), or null if it doesn't look right
  function phoneDigits() {
    var c = byIso[select.value];
    var raw = numberBox.value.trim();
    if (!c || !raw || /[^\d\s().+-]/.test(raw)) return null;
    var d = raw.replace(/\D/g, "");
    var code = String(c[2]);
    if (/^\s*(\+|00)/.test(raw)) {          // they typed the country code anyway
      d = d.replace(/^00/, "");
      if (d.indexOf(code) !== 0) return null;
      d = d.slice(code.length);
    }
    d = d.replace(/^0+/, "");                // drop the local leading 0
    return d.length >= c[3] && d.length <= c[4] ? d : null;
  }

  // field checks: first name, email and phone are required
  var rules = {
    first_name: function (v) { return v.trim().length > 0; },
    // also no dot at the start, right before/after the @, or twice in a row (Gmail can't send to those)
    email: function (v) { v = v.trim(); return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) && !/^\.|\.\.|\.@|@\./.test(v); },
    phone_number: function () { return phoneDigits() !== null; }
  };
  function check(input) {
    var rule = rules[input.name];
    if (!rule) return true;
    var ok = rule(input.value);
    input.closest(".reg-field").classList.toggle("invalid", !ok);
    input.setAttribute("aria-invalid", ok ? "false" : "true");
    return ok;
  }
  form.querySelectorAll("input").forEach(function (input) {
    input.addEventListener("blur", function () { if (input.value) check(input); });
    input.addEventListener("input", function () {
      if (input.closest(".reg-field") && input.closest(".reg-field").classList.contains("invalid")) check(input);
    });
  });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var firstBad = null;
    Object.keys(rules).forEach(function (name) {
      var input = form.elements[name];
      if (!check(input) && !firstBad) firstBad = input;
    });
    if (firstBad) { firstBad.focus(); return; }

    bootcampDates();                       // in case the page was left open past the switch
    var info = window.BOOTCAMP || {};
    form.elements.bootcamp_dates.value = info.dates || "";
    form.elements.bootcamp_times.value = [].concat(personTimes(info, select.value)).join(" / ");
    form.elements.bootcamp_mode.value = info.mode || "";
    if (form.elements.batch) form.elements.batch.value = info.batch || "";
    var country = byIso[select.value];
    form.elements.phone.value = "+" + country[2] + " " + phoneDigits();   // e.g. +91 9876543210
    form.elements.country.value = country[1];
    var data = new FormData(form);
    var name = form.elements.first_name.value.trim();
    var endpoint = window.FORM_ENDPOINT;
    var payment = paymentLink(info.batch, name, form.elements.email.value.trim(), country[2], phoneDigits());

    function done(testMode) {
      if (payment) { window.location.href = payment; return; }   // paid page: go to the chosen batch's payment page
      if (window.THANK_YOU_URL) {                                  // free page: go to the thank-you page
        window.location.href = window.THANK_YOU_URL + (testMode ? "?test=1" : "");
        return;
      }
      modal.querySelector("[data-name]").textContent = name;
      modal.querySelector(".reg-test").hidden = !testMode;
      form.reset();
      select.value = guess;
      updateCountry();
      showStep("done");
    }

    if (!endpoint) { done(true); return; }   // TEST MODE: nothing is sent anywhere

    submit.disabled = true;
    status.textContent = "Sending…";
    var google = endpoint.indexOf("script.google.com") !== -1;
    var finished = false;
    var finish = function () { if (finished) return; finished = true; status.textContent = ""; done(false); };
    fetch(endpoint, {
      method: "POST",
      body: google ? new URLSearchParams(data) : data,   // Google scripts read this format most reliably
      mode: google ? "no-cors" : "cors",
      keepalive: google,                                  // keeps sending even after we move to the thank-you page
      headers: google ? {} : { Accept: "application/json" }
    }).then(function (res) {
      if (!google && !res.ok) throw new Error("Bad response");
      finish();
    }).catch(function () {
      if (finished) return;
      finished = true;
      status.textContent = "Sorry, something went wrong. Please try again, or email support@hemantsajwan.com.";
    }).then(function () { submit.disabled = false; });
    // The Google script takes a few seconds (sheet, email, WhatsApp). Don't make people wait for it:
    // once the registration is on its way, go to the thank-you page; the script finishes on its own.
    if (google) setTimeout(finish, 1500);
  });
})();

// Fill in the bootcamp dates, time(s) and mode from window.BOOTCAMP (set at the top of each page)
function fillBootcamp() {
  var info = window.BOOTCAMP;
  if (!info) return;
  document.querySelectorAll("[data-bootcamp]").forEach(function (el) {
    var value = info[el.getAttribute("data-bootcamp")];
    if (value == null) return;
    if (Array.isArray(value)) {
      var joiner = el.getAttribute("data-join");
      // Don't break a time in the middle: on one line (sticky bar) keep "11 AM IST (India)" together;
      // on separate lines keep "4:30 PM AEDT" together and let only "(Australia)" wrap
      value = value.map(function (t) {
        return joiner ? t.replace(/ /g, "\u00a0") : t.replace(/ (?!\()/g, "\u00a0");
      }).join(joiner || "\n");
    }
    el.textContent = value;
  });
}
fillBootcamp();

// Keep the copyright year current
var year = document.getElementById("year");
if (year) year.textContent = new Date().getFullYear();

// Testimonial carousel: arrows, dots, counter and swipe (swipe is built into the browser)
document.querySelectorAll("[data-carousel]").forEach(function (box) {
  var track = box.querySelector(".carousel-track");
  var slides = track.children;
  var dots = box.querySelector(".carousel-dots");
  var count = box.querySelector(".carousel-count");
  var current = 0;

  for (var i = 0; i < slides.length; i++) {
    var dot = document.createElement("button");
    dot.type = "button";
    dot.setAttribute("role", "tab");
    dot.setAttribute("aria-label", "Testimonial " + (i + 1));
    dot.addEventListener("click", goTo.bind(null, i));
    dots.appendChild(dot);
  }

  function goTo(i) {
    i = (i + slides.length) % slides.length; // wrap around at either end
    track.scrollTo({ left: slides[i].offsetLeft - track.offsetLeft });
  }

  function update() {
    current = Math.round(track.scrollLeft / track.clientWidth);
    Array.prototype.forEach.call(dots.children, function (d, i) {
      d.setAttribute("aria-selected", i === current ? "true" : "false");
    });
    count.textContent = (current + 1) + " / " + slides.length;
  }

  box.querySelector(".prev").addEventListener("click", function () { goTo(current - 1); });
  box.querySelector(".next").addEventListener("click", function () { goTo(current + 1); });
  track.addEventListener("scroll", function () { window.requestAnimationFrame(update); });
  update();
});
