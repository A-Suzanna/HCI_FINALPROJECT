/* =========================================================
   StudySpace - plain JavaScript, no libraries.
   1. Data        5. Validation      8. Popup, toast, notify
   2. State       6. Controls        9. Home, steps, navigation
   3. Helpers     7. Theme           (start-up at the bottom)
   4. Booking flow: step 3 map, step 4 hold, step 5 check-in, step-away, history
   ========================================================= */

const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, "0");
const toMin = t => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const fmt = m => pad(Math.floor(m / 60) % 24) + ":" + pad(m % 60);
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const roundUp5 = m => Math.ceil(m / 5) * 5;
const mmss = s => pad(Math.floor(s / 60)) + ":" + pad(s % 60);
const secsLeft = ts => Math.max(0, Math.ceil((ts - Date.now()) / 1000));
const REMINDER_BEFORE_MIN = 5;   // minutes before a booking ends. Set to 1 to test quickly.
const WINDOW_MIN = 20;           // the time allowed to check in, and the step-away break length
const HOLD_MINUTES = 20;         // seat hold while the user fills in the form
const RING_LEN = 339.3;          // circumference of the ring (2 x pi x 54)

// ---------- 1. Data ----------
const ICONS = {
  bolt:   '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  window: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M12 3v18M4 12h16"/>',
  quiet:  '<path d="M4 10v4h3l5 4V6L7 10z"/><path d="M16 9a4 4 0 0 1 0 6"/>',
  check:  '<path d="M5 12.5 10 17 19 7"/>',
  cross:  '<path d="M6 6l12 12M18 6 6 18"/>',
  star:   '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  minus:  '<path d="M5 12h14"/>',
  moon:   '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  sun:    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  book:   '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/>',
  sofa:   '<path d="M4 11V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3"/><path d="M2 13a2 2 0 0 1 4 0v2h12v-2a2 2 0 0 1 4 0v5H2z"/>',
  group:  '<circle cx="9" cy="8" r="3.5"/><circle cx="17" cy="9" r="2.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M15 14.5a5 5 0 0 1 6.5 5.5"/>',
  user:   '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  clock:  '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  pin:    '<path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>'
};
const icon = (name, cls) => '<svg class="' + (cls || "ico") + '" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + '</svg>';

// Three places: Library and Student Lounge (single), Meeting Rooms (groups only).
const LOCATIONS = [
  { id: "lib",    name: "Library",        note: "Quiet floor, window seats and group tables", icon: "book",  singles: 18, groups: 6 },
  { id: "lounge", name: "Student Lounge", note: "Relaxed lounges with group tables",          icon: "sofa",  singles: 10, groups: 4 },
  { id: "rooms",  name: "Meeting Rooms",  note: "4 private rooms for groups",                 icon: "group", singles: 0,  groups: 4 }
];
const ROOM_CAP = [4, 6, 6, 8];
const SEATS = [];
LOCATIONS.forEach(loc => {
  for (let i = 0; i < loc.singles; i++) SEATS.push({ id: loc.id + "-A" + (i + 1), label: "A" + (i + 1), loc: loc.id, zone: "A", capacity: 1,
    power: i % 3 !== 0, window: i % 6 < 2, quiet: i % 3 === 0 });
  for (let i = 0; i < loc.groups; i++) {
    const room = loc.id === "rooms";
    SEATS.push({ id: loc.id + "-B" + (i + 1), label: (room ? "R" : "B") + (i + 1), loc: loc.id, zone: "B",
      capacity: room ? ROOM_CAP[i] : (i % 2 === 0 ? 4 : 6),
      power: room ? true : i % 3 !== 0, window: room ? false : i % 4 === 0, quiet: room ? true : i % 3 === 1 });
  }
});

// Demo bookings made by other students (minutes after midnight).
const DEMO_BOOKINGS = [
  { seat: "lib-A1",    start: 840, end: 900 },
  { seat: "lib-A4",    start: 840, end: 960 },
  { seat: "lounge-A2", start: 840, end: 960 },
  { seat: "lounge-A7", start: 780, end: 870 },
  { seat: "rooms-R2",  start: 840, end: 930 },
  { seat: "lib-B2",     start: 840, end: 930 }
];
let bookings = DEMO_BOOKINGS.map(b => ({ ...b }));

// ---------- 2. State ----------
const state = {
  screen: "home",
  step: 1,
  type: "single",          // "single" or "group"
  loc: "lib",
  dur: 60,
  size: 3,
  filters: { power: false, window: false, quiet: false },
  pick: null,              // seat id held while the user fills in the form
  holdUntil: 0,
  mine: null,              // the user's booking
  history: [],             // past bookings: cancelled, released or ended
  reminded: false
};

// ---------- 3. Helpers ----------
function currentRange() {
  const v = $("startTime").value;
  if (!v) return { error: "Choose a start time." };
  const s = toMin(v);
  if (s < nowMin()) return { error: "That time has already passed today. Choose a later time." };
  if (s + state.dur > 1440) return { error: "A booking must end before midnight." };
  return { start: s, end: s + state.dur };
}
function zoneOf() { return state.type === "group" ? "B" : "A"; }
function unitName(seat) {
  return seat.zone === "A" ? "single seat" : (seat.loc === "rooms" ? "meeting room" : "group table");
}
function locationsForType() {
  return LOCATIONS.filter(l => state.type === "group" ? l.groups > 0 : l.singles > 0);
}
function statusOf(seat, r) {
  const hits = bookings.filter(b => b.seat === seat.id && b.start < r.end && r.start < b.end);
  if (hits.length) return (state.mine && hits.includes(state.mine.ref)) ? "yours" : "taken";
  if (state.type === "group" && seat.capacity < state.size) return "off";
  if (state.filters.power && !seat.power) return "off";
  if (state.filters.window && !seat.window) return "off";
  if (state.filters.quiet && !seat.quiet) return "off";
  return "free";
}
function isFree(seatId, s, e) {
  return bookings.every(b => b.seat !== seatId || b.end <= s || e <= b.start);
}
function describe(seatId) {
  const seat = SEATS.find(s => s.id === seatId);
  const loc = LOCATIONS.find(l => l.id === seat.loc);
  return loc.name + ", " + (seat.zone === "A" ? "seat " : (seat.loc === "rooms" ? "room " : "table ")) + seat.label;
}
function msUntil(min) {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  return d.getTime() + min * 60000 - Date.now();
}
function hms(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return pad(Math.floor(s / 3600)) + ":" + pad(Math.floor(s % 3600 / 60)) + ":" + pad(s % 60);
}
function newBookingId() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 5; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return "SS-" + s;
}

// ---------- 4. Booking flow ----------
// Step 2: locations for the chosen type
function renderLocations() {
  const zone = zoneOf();
  const r = currentRange();
  $("locations").innerHTML = "";
  locationsForType().forEach(loc => {
    const free = r.error ? "-" : SEATS.filter(s => s.loc === loc.id && s.zone === zone && isFree(s.id, r.start, r.end)).length;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "loc-card";
    b.innerHTML = '<span class="benefit-ico">' + icon(loc.icon) + '</span><b>' + loc.name + '</b><small>' + loc.note + '</small>' +
      '<span class="loc-free">' + free + " free</span>";
    b.onclick = () => { state.loc = loc.id; clearPick(false); setStep(3); };
    $("locations").appendChild(b);
  });
}

// Step 3: seat map
function drawMap() {
  const r = currentRange();
  const zone = zoneOf();
  const loc = LOCATIONS.find(l => l.id === state.loc);
  $("zoneTitle").textContent = loc.name + " · " + (zone === "A" ? "Single seats" : (loc.id === "rooms" ? "Meeting rooms" : "Group tables"));
  $("grid").innerHTML = "";
  $("empty").classList.add("hidden");
  $("legend").innerHTML = legendHtml();

  if (r.error) {
    $("count").textContent = r.error;
    clearPick(false);
    renderSelected(null);
    return;
  }

  let free = 0;
  const freeIds = [];
  SEATS.filter(s => s.loc === loc.id && s.zone === zone).forEach(seat => {
    const status = statusOf(seat, r);
    if (status === "free") { free++; freeIds.push(seat.id); }
    const isPick = state.pick === seat.id;
    const label = isPick ? "Selected" : { free: "Free", taken: "Taken", yours: "Yours", off: "Not matching" }[status];
    const glyph = isPick ? "star" : { free: "check", taken: "cross", yours: "star", off: "minus" }[status];
    const feats = [seat.power && "power plug", seat.window && "near a window", seat.quiet && "quiet"].filter(Boolean);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "seat s-" + (isPick ? "free" : status) + (isPick ? " picked" : "");
    btn.innerHTML = '<span class="seat-id">' + seat.label + '</span>' +
      '<span class="seat-status">' + icon(glyph) + label + '</span>' +
      '<span class="seat-feat">' + (seat.power ? icon("bolt") : "") + (seat.window ? icon("window") : "") + (seat.quiet ? icon("quiet") : "") + '</span>';
    btn.setAttribute("aria-label", "Seat " + seat.label + ", " + label +
      (zone === "B" ? ", up to " + seat.capacity + " people" : "") + (feats.length ? ", " + feats.join(", ") : ""));
    btn.disabled = !isPick && (status !== "free" || !!state.mine);
    btn.title = state.mine && status === "free" && !isPick ? "Cancel your current booking first" : "";
    if (status === "free" && !state.mine && !isPick) btn.onclick = () => pickSeat(seat.id);
    $("grid").appendChild(btn);
  });

  if (state.pick && !freeIds.includes(state.pick)) clearPick(false);
  const unit = zone === "A" ? "single seat" : (loc.id === "rooms" ? "meeting room" : "group table");
  $("count").textContent = free + " " + unit + (free === 1 ? "" : "s") + " free from " + fmt(r.start) + " to " + fmt(r.end);
  $("empty").classList.toggle("hidden", free > 0);
  renderSelected(r);
}
function legendHtml() {
  return '<span>' + icon("check") + 'Free</span>' +
         '<span>' + icon("cross") + 'Taken</span>' +
         '<span>' + icon("star") + 'Yours or selected</span>' +
         '<span>' + icon("minus") + 'Not matching filters</span>';
}
function renderSelected(r) {
  const seat = SEATS.find(s => s.id === state.pick);
  const btn = $("toDetails");
  if (!seat || !r || r.error) {
    $("selBody").innerHTML = '<span class="benefit-ico big">' + icon("pin") + '</span><p class="muted">Tap a green seat on the map to see its details.</p>';
    btn.disabled = true;
    btn.textContent = "Choose a seat to continue";
    return;
  }
  $("selBody").innerHTML = '<span class="benefit-ico big">' + icon(seat.zone === "A" ? "user" : "group") + '</span>' +
    '<h2>' + (seat.zone === "A" ? "Seat " : (seat.loc === "rooms" ? "Room " : "Table ")) + seat.label + '</h2>' +
    '<p class="muted">' + LOCATIONS.find(l => l.id === seat.loc).name + '</p>' +
    '<div class="summary"><div>' + icon("clock") + ' ' + fmt(r.start) + " to " + fmt(r.end) + '</div>' +
    '<div class="muted">' + durationText() + (seat.zone === "B" ? " · up to " + seat.capacity + " people" : "") + '</div></div>';
  btn.disabled = false;
  btn.textContent = "Continue";
}
function pickSeat(id) {
  state.pick = id;
  state.holdUntil = Date.now() + HOLD_MINUTES * 60000;
  drawMap();
}
function clearPick(redraw) {
  state.pick = null;
  state.holdUntil = 0;
  if (redraw) drawMap();
}
function durationText() {
  return state.dur === 60 ? "1 hour" : state.dur % 60 === 0 ? (state.dur / 60) + " hours" : state.dur + " minutes";
}

// Step 4: summary and details
function renderDetails() {
  const seat = SEATS.find(s => s.id === state.pick);
  const r = currentRange();
  if (!seat || r.error) { setStep(3); return; }
  $("pickSummary").textContent = describe(seat.id) + (seat.zone === "B" ? " for " + state.size + " people" : "") +
    ", " + fmt(r.start) + " to " + fmt(r.end) + " (" + durationText() + ").";
  $("holdTimer").textContent = mmss(secsLeft(state.holdUntil));
}

$("confirmBtn").onclick = () => {
  const okName = validateName(), okId = validateId();
  if (!okName || !okId) return;
  const r = currentRange();
  if (r.error) { toast(r.error); return; }
  if (!state.pick || !isFree(state.pick, r.start, r.end)) {
    toast("That seat is no longer free. Please choose another.");
    clearPick(false);
    setStep(3);
    return;
  }
  const booking = { seat: state.pick, start: r.start, end: r.end };
  bookings.push(booking);
  state.mine = {
    seat: booking.seat, start: booking.start, end: booking.end, ref: booking,
    name: $("name").value.trim(), id: newBookingId(),
    status: "held", checkUntil: Date.now() + WINDOW_MIN * 60000,
    away: 0, awayUsed: false
  };
  clearPick(false);
  state.reminded = false;
  $("name").value = "";
  $("sid").value = "";
  setStep(5);
  notify("Seat booked", describe(booking.seat) + " is reserved. Check in within 20 minutes.", true);
};

// Step 5: check-in, step-away, cancel
function renderConfirmed() {
  const m = state.mine;
  if (!m) { setStep(1); return; }
  $("bookingId").textContent = m.id;
  $("details").innerHTML =
    '<div><dt>Location</dt><dd>' + LOCATIONS.find(l => l.id === SEATS.find(s => s.id === m.seat).loc).name + '</dd></div>' +
    '<div><dt>Seat</dt><dd>' + describe(m.seat).split(", ")[1] + '</dd></div>' +
    '<div><dt>Time</dt><dd>' + fmt(m.start) + " to " + fmt(m.end) + '</dd></div>' +
    '<div><dt>Name</dt><dd>' + m.name + '</dd></div>' +
    '<div><dt>Status</dt><dd>' + (m.status === "held" ? "Held, not checked in" : "Checked in") + '</dd></div>';
  $("checkActions").innerHTML = actionsHtml(m);
  tickRing();
}
function actionsHtml(m) {
  if (m.status === "held") {
    return '<button class="btn" type="button" data-checkin>I am here, check in</button>' +
           '<button class="link danger" type="button" data-cancel>Cancel reservation</button>';
  }
  return awayHtml(m) + '<button class="link danger" type="button" data-cancel>Cancel reservation</button>';
}
function awayHtml(m) {
  if (m.away) return '<button class="btn ghost" type="button" data-back>I am back (<span class="away-timer">' + mmss(secsLeft(m.away)) + '</span> left)</button>';
  if (m.awayUsed) return '<p class="muted">You have used your 20-minute break for this booking.</p>';
  return '<button class="btn ghost" type="button" data-away>Step away for 20 minutes</button>';
}
function tickRing() {
  const m = state.mine;
  if (!m) return;
  const total = WINDOW_MIN * 60;
  let frac, left = null;
  if (m.status === "held") left = secsLeft(m.checkUntil);
  else if (m.away) left = secsLeft(m.away);
  if (left !== null) {
    frac = Math.min(Math.max(left / total, 0), 1);
    $("checkTime").textContent = mmss(left);
    $("checkLabel").textContent = m.status === "held" ? "left to check in" : "left on your break";
  } else {
    // checked in: the ring shows how much of the booking is left
    frac = Math.min(Math.max(msUntil(m.end) / ((m.end - m.start) * 60000), 0), 1);
    $("checkTime").textContent = hms(msUntil(m.end));
    $("checkLabel").textContent = "until your booking ends";
  }
  $("ringFg").style.strokeDashoffset = RING_LEN * (1 - frac);
  const ring = document.querySelector(".ring");
  ring.classList.toggle("warn", left !== null && left <= total / 2 && left > 300);
  ring.classList.toggle("danger", left !== null && left <= 300);
}
function renderMine() {
  const m = state.mine;
  $("mineCard").classList.toggle("hidden", !m);
  $("mineEmpty").classList.toggle("hidden", !!m);
  $("navBadge").classList.toggle("hidden", !m);
  if (m) {
    $("mineCard").innerHTML =
      '<span class="mine-status' + (m.status === "checked" ? " checked" : "") + '">' + (m.status === "held" ? "Held, check in soon" : "Checked in") + '</span>' +
      '<h2>' + describe(m.seat) + '</h2>' +
      '<p class="muted">' + fmt(m.start) + " to " + fmt(m.end) + " · booked for " + m.name + " · " + m.id + '</p>' +
      '<div class="btn-row">' + (m.status === "held"
        ? '<button class="btn" type="button" data-checkin>I am here, check in</button>'
        : awayHtml(m)) +
      '<button class="link danger" type="button" data-cancel>Cancel booking</button></div>';
  }
  renderHistory();
}
function renderHistory() {
  if (!state.history.length) { $("history").innerHTML = '<p class="muted">No past bookings yet.</p>'; return; }
  $("history").innerHTML = state.history.map(h =>
    '<div class="hist-item"><div><b>' + h.text + '</b><br><small>' + h.when + ' · ' + h.id + '</small></div>' +
    '<span class="hist-tag' + (h.result === "Ended" ? " ended" : "") + '">' + h.result + '</span></div>').join("");
}
function addHistory(result) {
  const m = state.mine;
  state.history.unshift({ id: m.id, text: describe(m.seat), when: fmt(m.start) + " to " + fmt(m.end), result });
}
function releaseMine(result, reason) {
  addHistory(result);
  bookings = bookings.filter(b => b !== state.mine.ref);
  state.mine = null;
  renderMine();
  if (reason) notify("Booking " + result.toLowerCase(), reason);
}

// Event delegation for all buttons that appear on the page
document.addEventListener("click", e => {
  const t = e.target;
  if (t.closest("[data-checkin]")) {
    state.mine.status = "checked";
    state.mine.checkUntil = 0;
    toast("Checked in. Your seat is yours until " + fmt(state.mine.end) + ".");
    renderConfirmed(); renderMine(); renderBanner();
  }
  if (t.closest("[data-away]")) {
    state.mine.away = Date.now() + WINDOW_MIN * 60000;
    state.mine.awayUsed = true;
    toast("Break started. Come back within 20 minutes.");
    renderConfirmed(); renderMine(); renderBanner();
  }
  if (t.closest("[data-back]")) {
    state.mine.away = 0;
    toast("Welcome back.");
    renderConfirmed(); renderMine(); renderBanner();
  }
  if (t.closest("[data-cancel]")) {
    popup("Cancel your booking at " + describe(state.mine.seat) + "? The seat will be free for others.",
      () => { releaseMine("Cancelled"); toast("Booking cancelled."); if (state.screen === "book") setStep(1); },
      "Keep booking", "Yes, cancel");
  }
});

// ---------- 5. Validation ----------
function showError(inputId, errId, msg) {
  $(errId).textContent = msg;
  $(inputId).classList.toggle("invalid", msg !== "");
  $(inputId).setAttribute("aria-invalid", msg !== "");
}
function validateName() {
  const v = $("name").value.trim();
  let msg = "";
  if (!v) msg = "Please enter your name.";
  else if (!/^\p{L}+(?:[ '\u2019-]\p{L}+)*$/u.test(v)) msg = "Name can only contain letters (spaces, hyphens and apostrophes are fine).";
  showError("name", "nameErr", msg);
  return msg === "";
}
function validateId() {
  const v = $("sid").value.trim();
  let msg = "";
  if (!v) msg = "Please enter your student ID.";
  else if (!/^\d+$/.test(v)) msg = "Student ID must contain numbers only.";
  else if (v.length !== 10) msg = "Student ID must be exactly 10 digits (you typed " + v.length + ").";
  showError("sid", "sidErr", msg);
  return msg === "";
}
[["name", validateName, "nameErr"], ["sid", validateId, "sidErr"]].forEach(([id, check, errId]) => {
  $(id).addEventListener("blur", check);
  $(id).addEventListener("input", () => { if ($(errId).textContent) check(); });
});

// ---------- 6. Controls ----------
document.querySelectorAll("[data-type]").forEach(b => b.onclick = () => {
  state.type = b.dataset.type;
  state.loc = locationsForType()[0].id;
  $("sizeWrap").classList.toggle("hidden", state.type !== "group");
  setStep(2);
});
document.querySelectorAll("[data-dur]").forEach(b => b.onclick = () => {
  state.dur = Number(b.dataset.dur);
  document.querySelectorAll("[data-dur]").forEach(x => x.classList.toggle("active", x === b));
  clearPick(false);
  drawMap();
});
document.querySelectorAll("[data-quick]").forEach(b => b.onclick = () => {
  $("startTime").value = fmt(roundUp5(nowMin() + (b.dataset.quick === "now" ? 0 : 30)));
  drawMap();
});
$("startTime").onchange = drawMap;
$("groupSize").onchange = e => { state.size = Number(e.target.value); drawMap(); };
document.querySelectorAll("[data-filter]").forEach(c => c.onclick = () => {
  state.filters[c.dataset.filter] = !state.filters[c.dataset.filter];
  c.classList.toggle("active", state.filters[c.dataset.filter]);
  drawMap();
});
function clearFilters() {
  state.filters = { power: false, window: false, quiet: false };
  document.querySelectorAll("[data-filter]").forEach(c => c.classList.remove("active"));
  drawMap();
}
$("clearFilters").onclick = clearFilters;
$("emptyClear").onclick = clearFilters;
$("toDetails").onclick = () => setStep(4);
$("clearHistory").onclick = () => { state.history = []; renderHistory(); toast("History cleared."); };
$("resetDemo").onclick = () => popup("Reset the demo? Bookings and history will be cleared.", () => {
  bookings = DEMO_BOOKINGS.map(b => ({ ...b }));
  state.mine = null; state.history = []; clearPick(false);
  renderMine(); renderBanner(); show("home");
  toast("Demo data reset.");
}, "Cancel", "Reset");

// ---------- 7. Theme ----------
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $("themeBtn").innerHTML = icon(theme === "dark" ? "sun" : "moon", "");
  $("themeBtn").setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
}
$("themeBtn").onclick = () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  try { localStorage.setItem("studyspace-theme", next); } catch (e) {}
};

// ---------- 8. Popup, toast, notifications ----------
function popup(msg, onOk, cancelText, okText) {
  $("modalText").textContent = msg;
  $("modalOk").textContent = okText || "OK";
  $("modalCancel").classList.toggle("hidden", !cancelText);
  $("modalCancel").textContent = cancelText || "";
  $("overlay").classList.add("show");
  $("modalOk").onclick = () => { $("overlay").classList.remove("show"); onOk(); };
  $("modalCancel").onclick = () => $("overlay").classList.remove("show");
}
function toast(msg) {
  $("toast").textContent = msg;
  $("toast").classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $("toast").classList.remove("show"), 3500);
}
function notify(title, body, ask) {
  toast(title);
  if (!("Notification" in window)) return;
  const send = () => { try { new Notification("StudySpace: " + title, { body }); } catch (e) {} };
  if (Notification.permission === "granted") send();
  else if (ask && Notification.permission === "default") {
    Notification.requestPermission().then(p => { if (p === "granted") send(); });
  }
}

// ---------- 9. Home, steps, navigation ----------
function renderHome() {
  $("homeLocs").innerHTML = "";
  LOCATIONS.forEach(loc => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "loc-tile";
    b.innerHTML = '<span class="benefit-ico">' + icon(loc.icon) + '</span><b>' + loc.name + '</b><small>' + loc.note + '</small>';
    b.onclick = () => {
      state.type = loc.singles > 0 ? "single" : "group";
      state.loc = loc.id;
      $("sizeWrap").classList.toggle("hidden", state.type !== "group");
      setStep(2);
      show("book");
    };
    $("homeLocs").appendChild(b);
  });
}
function renderBanner() {
  const b = $("homeBanner");
  const m = state.mine;
  if (!m) { b.classList.add("hidden"); return; }
  b.classList.remove("hidden");
  let text = describe(m.seat) + ". " + (m.status === "held" ? "Check in within " + mmss(secsLeft(m.checkUntil)) : "Ends in " + hms(msUntil(m.end)));
  if (m.away) text += ". You are on a break, back within " + mmss(secsLeft(m.away));
  $("bannerText").textContent = text;
}
function setStep(n) {
  if (n === 5 && !state.mine) n = 1;
  state.step = n;
  for (let i = 1; i <= 5; i++) $("step" + i).classList.toggle("hidden", i !== n);
  document.querySelectorAll(".stepper li").forEach(li => {
    const k = Number(li.dataset.step);
    li.classList.toggle("current", k === n);
    li.classList.toggle("done", k < n || (k === 5 && state.mine && n !== 5));
  });
  const subs = ["Will you study alone or with a group?", "Choose where you want to study.",
    "Pick a time, a length and a seat.", "Check the summary and enter your details.", "Your seat is reserved."];
  $("stepSub").textContent = subs[n - 1];
  $("backStep").classList.toggle("hidden", n === 5);
  if (n === 2) renderLocations();
  if (n === 3) drawMap();
  if (n === 4) renderDetails();
  if (n === 5) renderConfirmed();
}
document.querySelectorAll(".stepper li").forEach(li => li.onclick = () => {
  const k = Number(li.dataset.step);
  if (k < state.step && k <= 4) setStep(k);
});
document.querySelectorAll("[data-goto]").forEach(b => b.onclick = () => setStep(Number(b.dataset.goto)));
$("backStep").onclick = () => setStep(Math.max(1, state.step - 1));

function show(screen) {
  state.screen = screen;
  document.querySelectorAll(".screen").forEach(s => s.classList.toggle("active", s.id === screen));
  document.querySelectorAll(".nav a").forEach(a => a.classList.toggle("active", a.dataset.nav === screen));
  window.scrollTo(0, 0);
  if (screen === "home") { renderHome(); renderBanner(); }
  if (screen === "book") setStep(state.mine ? 5 : (state.step === 5 ? 1 : state.step));
  if (screen === "mine") renderMine();
}
document.querySelectorAll("[data-nav]").forEach(a => a.addEventListener("click", e => {
  if (a.tagName === "A") e.preventDefault();
  show(a.dataset.nav);
}));
$("brandLink").onclick = e => { e.preventDefault(); show("home"); };
$("startBtn").onclick = () => {
  $("startTime").value = fmt(roundUp5(nowMin()));
  show("book");
  setStep(1);
};

// Once a second: holds, check-in window, step-away break, booking end, and countdowns.
setInterval(() => {
  if (state.pick && state.step >= 3) {
    if (Date.now() >= state.holdUntil) {
      clearPick(false);
      toast("Your " + HOLD_MINUTES + "-minute hold expired. Choose the seat again.");
      if (state.step === 4) setStep(3); else drawMap();
    } else if (state.step === 4) {
      $("holdTimer").textContent = mmss(secsLeft(state.holdUntil));
    }
  }
  const m = state.mine;
  if (m) {
    if (m.status === "held" && Date.now() >= m.checkUntil) {
      releaseMine("Released", "You did not check in within 20 minutes, so the seat was released.");
      if (state.screen === "book" && state.step === 5) setStep(1);
    } else if (m.status === "checked" && m.away && Date.now() >= m.away) {
      releaseMine("Released", "You did not return from your break in time, so the seat was released.");
      if (state.screen === "book" && state.step === 5) setStep(1);
    } else if (nowMin() >= m.end) {
      releaseMine("Ended", describe(m.seat) + " is free again.");
      if (state.screen === "book" && state.step === 5) setStep(1);
    } else {
      if (!m.reminded && nowMin() >= m.end - REMINDER_BEFORE_MIN) {
        m.reminded = true;
        notify("Booking ends soon", describe(m.seat) + " ends at " + fmt(m.end) + ".");
      }
      if (state.step === 5) tickRing();
      document.querySelectorAll(".away-timer").forEach(el => el.textContent = mmss(secsLeft(m.away)));
    }
  }
  if (state.screen === "home") renderBanner();
  if (state.step === 5 && state.mine) renderBanner();
}, 1000);

(function init() {
  $("startTime").value = fmt(roundUp5(nowMin()));
  let saved = null;
  try { saved = localStorage.getItem("studyspace-theme"); } catch (e) {}
  const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(saved || (dark ? "dark" : "light"));
  renderHome();
  renderMine();
  setStep(1);
})();
