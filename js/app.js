import { CYCLE_DAYS, learn, chance, coldLine, interval, coldest, suggest, safeLine, MIN_LOGS, forecastSd } from "./engine.js";
import { findCity, getWeather, cycleSeries, dayNumber } from "./weather.js";
import { TIPS, REPORT, EMERGENCY } from "./label.js";

const $ = (id) => document.getElementById(id);
const KEY = "warm-window-v1";
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const blank = () => ({ unit: /^en-(US|LR|MM)/.test(navigator.language) ? "F" : "C", open: 8, close: 18, place: null, infusion: null, errands: [], logs: [], weather: null });
let state = blank();
let example = null; // { now: {date, hour} } while the example is open; never saved
let undoLog = null;

// ---------- storage
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.infusion && s.place) state = { ...blank(), ...s };
  } catch { /* a broken save starts fresh */ }
}
function save() {
  if (example) return;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode: keep going in memory */ }
}

// ---------- time and words
const isoOf = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
function now() {
  if (example) return example.now;
  const t = new Date(Date.now() + (state.weather?.offset ?? -new Date().getTimezoneOffset() * 60) * 1000).toISOString();
  return { date: t.slice(0, 10), hour: +t.slice(11, 13) + +t.slice(14, 16) / 60 };
}
const idx = (date, hour) => (dayNumber(date) - dayNumber(state.infusion)) * 24 + hour;
const dateAt = (i) => isoOf(dayNumber(state.infusion) + Math.floor(i / 24));
const weekday = (iso, style = "long") => new Date(iso + "T00:00Z").toLocaleDateString("en-US", { weekday: style, timeZone: "UTC" });
const shortDate = (iso) => new Date(iso + "T00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const clock = (h) => `${h % 12 || 12}\u00a0${h % 24 < 12 ? "am" : "pm"}`;
const when = (i) => {
  const gap = Math.floor(i / 24) - Math.floor(idx(now().date, 0) / 24);
  const name = gap === 0 ? "today" : gap === 1 ? "tomorrow" : gap > 6 ? `${weekday(dateAt(i), "short")}, ${shortDate(dateAt(i))}` : weekday(dateAt(i));
  return `${name} at ${clock(i % 24)}`;
};
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const temp = (c) => `${Math.round(state.unit === "F" ? c * 1.8 + 32 : c)}°${state.unit}`.replace("-", "\u2212");
const shown = (c) => Math.round(state.unit === "F" ? c * 1.8 + 32 : c);

// ---------- derived
function view() {
  const n = now();
  const nowIdx = idx(n.date, n.hour);
  const today = Math.floor(nowIdx / 24);
  const series = cycleSeries(state.weather, state.infusion);
  const model = learn(state.logs);
  const lines = {};
  for (let d = 0; d < CYCLE_DAYS; d++) lines[d] = safeLine(state.logs, model, d, forecastSd(Math.max(0, d - today)), state.infusion);
  const busy = []; // fixed and accepted times first, then the rest in order, so two errands never get one slot
  const firm = (e) => e.chosen != null || e.keep || e.flex < 0;
  const items = state.errands.filter((e) => !e.done).sort((a, b) => firm(b) - firm(a) || idx(a.date, a.hour) - idx(b.date, b.hour)).map((e) => {
    const plannedIdx = idx(e.date, e.hour);
    const s = suggest({ index: plannedIdx, hours: e.hours, flexDays: e.flex }, series, model, { open: state.open, close: state.close, now: Math.ceil(nowIdx), today, lines, busy });
    const at = e.chosen ?? (e.keep ? plannedIdx : s ? s.index : plannedIdx);
    busy.push([at, at + e.hours]);
    return { e, plannedIdx, s, at, settled: e.chosen != null || e.keep };
  }).sort((a, b) => a.at - b.at);
  const over = (x) => (x.settled ? x.at : x.plannedIdx) + x.e.hours <= nowIdx;
  return { nowIdx, today, series, model, lines, items: items.filter((x) => !over(x)), past: items.filter(over) };
}

// ---------- chart
function chart(v) {
  const W = 1180, H = 372, L = 50, R = 10, T = 62, B = 46;
  const px = (i) => L + (i / (CYCLE_DAYS * 24)) * (W - L - R);
  const known = v.series.filter((x) => x != null);
  if (!known.length) return `<p>No forecast reaches these dates yet.</p>`;
  const lo = Math.floor((Math.min(...known) - 2) / 5) * 5;
  const hi = Math.ceil((Math.max(...known, Math.min(12, Math.max(...Object.values(v.lines)))) + 1) / 5) * 5;
  const py = (c) => T + ((hi - Math.max(lo, Math.min(hi, c))) / (hi - lo)) * (H - T - B);
  const path = (keep) => {
    let d = "", pen = false;
    v.series.forEach((c, i) => {
      if (c == null || !keep(i)) { pen = false; return; }
      d += `${pen ? "L" : "M"}${px(i).toFixed(1)} ${py(c).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const linePts = [[0, v.lines[0]], ...Object.entries(v.lines).map(([d, c]) => [+d * 24 + 12, c]), [CYCLE_DAYS * 24, v.lines[CYCLE_DAYS - 1]]];
  const lineD = linePts.map(([i, c], k) => `${k ? "L" : "M"}${px(i).toFixed(1)} ${py(c).toFixed(1)}`).join("");
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Feels-like temperature from ${shortDate(state.infusion)} for 14 days, with your cold line and errands">`;
  s += `<path d="${lineD}L${px(CYCLE_DAYS * 24)} ${H - B}L${L} ${H - B}Z" fill="#2a5a94" opacity=".42" class="linepath"/>`;
  const inUnit = (c) => (state.unit === "F" ? c * 1.8 + 32 : c), fromUnit = (u) => (state.unit === "F" ? (u - 32) / 1.8 : u);
  const gap = inUnit(hi) - inUnit(lo) > 30 ? 10 : 5;
  for (let u = Math.ceil(inUnit(lo) / gap) * gap, c; (c = fromUnit(u)) <= hi; u += gap) s += `<path d="M${L} ${py(c)}H${W - R}" stroke="#fff" opacity=".1"/><text x="${L - 8}" y="${py(c) + 5}" text-anchor="end" fill="#cfe3f7" font-size="14.5">${temp(c).slice(0, -1)}</text>`;
  for (let d = 0; d < CYCLE_DAYS; d++) {
    const iso = dateAt(d * 24), cur = d === v.today;
    s += `<path d="M${px(d * 24)} ${T - 4}V${H - B}" stroke="#fff" opacity=".13"/>`;
    s += `<text x="${px(d * 24 + 12)}" y="${H - 25}" text-anchor="middle" fill="${cur ? "#ffb547" : "#fff"}" font-size="15.5" font-weight="${cur ? 700 : 500}">${cur ? "Today" : weekday(iso, "short") + " " + +iso.slice(8)}</text>`;
    s += `<text x="${px(d * 24 + 12)}" y="${H - 7}" text-anchor="middle" fill="#cfe3f7" font-size="13.5">${d ? "day " + d : "infusion"}</text>`;
  }
  s += `<path d="${path(() => true)}" fill="none" stroke="#cfe3f7" stroke-width="1.4" opacity=".6"/>`;
  s += `<path d="${path((i) => i % 24 >= state.open && i % 24 <= state.close)}" fill="none" stroke="#e8f3ff" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/>`;
  s += `<path d="${lineD}" fill="none" stroke="#ff8f73" stroke-width="3" stroke-dasharray="9 6" class="linepath"/>`;
  if (v.nowIdx >= 0 && v.nowIdx < CYCLE_DAYS * 24) s += `<path d="M${px(v.nowIdx)} ${T - 4}V${H - B}" stroke="#ffb547" stroke-width="2"/>`;
  const ends = [-Infinity, -Infinity]; // two lanes for names
  for (const { e, plannedIdx, s: sug, at } of v.items) {
    const cold = coldest(v.series, at, e.hours);
    if (cold == null) continue;
    const x = px(at + e.hours / 2), y = py(cold);
    const pc = coldest(v.series, plannedIdx, e.hours);
    if (at !== plannedIdx && pc != null) {
      const x0 = px(plannedIdx + e.hours / 2), y0 = py(pc);
      s += `<path d="M${x0} ${y0}Q${(x + x0) / 2} ${Math.min(y, y0) - 34} ${x} ${y}" fill="none" stroke="#ffb547" stroke-width="2" stroke-dasharray="2 5" stroke-linecap="round"/><circle cx="${x0}" cy="${y0}" r="6.5" fill="#12233f" stroke="#fff" stroke-width="2.6"/>`;
    }
    const w = e.name.length * 8.4 + 8;
    const lx = Math.max(L + w / 2, Math.min(W - R - w / 2, x));
    const lane = ends.findIndex((x1) => lx - w / 2 > x1); // -1: no room, the card below still names it
    if (lane >= 0) ends[lane] = lx + w / 2 + 10;
    const ly = lane ? 42 : 18;
    if (lane >= 0) s += `<path d="M${x} ${ly + 6}V${y - 12}" stroke="#ffb547" stroke-width="1.5" opacity=".75"/><text x="${lx}" y="${ly}" text-anchor="middle" fill="#ffd79a" font-size="15.5" font-weight="600" paint-order="stroke" stroke="#12233f" stroke-width="5">${esc(e.name)}</text>`;
    s += at === plannedIdx && !(sug && sug.why !== "clears")
      ? `<g><circle cx="${x}" cy="${y}" r="9" fill="#ffb547"/><path d="M${x - 4} ${y}l3 3.4 5.4-6.6" fill="none" stroke="#12233f" stroke-width="2.4"/></g>`
      : at === plannedIdx ? `<circle cx="${x}" cy="${y}" r="7" fill="#12233f" stroke="#fff" stroke-width="2.8"/>`
      : `<g><rect x="${x - 8.5}" y="${y - 10.5}" width="17" height="21" rx="2.5" fill="#ffb547" stroke="#12233f" stroke-width="1.5"/><path d="M${x} ${y - 10}v20M${x - 8} ${y}h16" stroke="#12233f" stroke-width="1.8"/></g>`;
  }
  return s + "</svg>";
}

// ---------- text blocks
function headline(v) {
  if (v.today < 0) return `Your infusion is ${when(idx(state.infusion, 9)).split(" at ")[0]}. Add the errands that come after it.`;
  if (v.today >= CYCLE_DAYS) return "Two weeks have passed. Cold symptoms that are still there are worth a call to your care team.";
  const x = v.items[0];
  if (!x) return v.past.length ? "How did your last trip go?" : "Add an errand to find its best hour.";
  const n = x.e.name;
  if (x.settled || !x.s) return `Next: ${n}, ${when(x.at)}.`;
  const to = when(x.at), from = when(x.plannedIdx);
  if (x.s.why === "clears") return `${n}: ${from} is fine as planned.`.replace("is fine as planned", "stays above your cold line");
  if (x.s.why === "moved") return `${n}: go ${to} instead of ${from}.`;
  if (x.s.why === "least-cold") return `${n}: ${to} is the least cold time near your plan.`;
  return `${n}: no better hour nearby. Cover up ${from}.`;
}

function errandCard({ e, plannedIdx, s, at, settled }, v) {
  const f = (i) => coldest(v.series, i, e.hours);
  const slot = (i, cls, word) => `<div class="slot ${cls}">${word}<b>${cap(when(i))}</b>${f(i) == null ? "Forecast not out yet" : `feels like ${temp(f(i))}`}</div>`;
  let body, why, acts = "";
  if (settled) {
    body = `<div class="times one">${slot(at, "go", "You are going")}</div>`;
    why = "Warm Window will ask how it went afterwards.";
    acts = `<button class="plain" data-act="ics">Add to calendar</button><button class="plain" data-act="undo">Change</button>`;
  } else if (!s) {
    body = `<div class="times one">${slot(plannedIdx, "cold", "You planned")}</div>`;
    why = "The forecast does not reach this day yet. Check back closer to it.";
  } else if (s.why === "moved" || s.why === "least-cold") {
    body = `<div class="times">${slot(plannedIdx, "was", "You planned")}<span class="arrow" aria-hidden="true">→</span>${slot(s.index, "go", "Suggested")}</div>`;
    const gain = shown(s.feels) - shown(s.planned.feels);
    why = s.why === "moved"
      ? `The smallest change that clears your cold line that day (${temp(s.line)}).`
      : `${gain > 0 ? `${gain} degrees warmer, but still` : "Still"} below your cold line that day (${temp(s.line)}). Nothing within your limits clears it.`;
    acts = `<button class="main" data-act="take">Go at the suggested time</button><button class="plain" data-act="keep">Keep my plan</button>`;
  } else if (s.why === "clears") {
    body = `<div class="times one">${slot(plannedIdx, "go", "Your plan works")}</div>`;
    why = `Above your cold line that day (${temp(s.line)}). No need to move it.`;
    acts = `<button class="plain" data-act="keep">Keep it</button>`;
  } else {
    body = `<div class="times one">${slot(plannedIdx, "cold", e.flex < 0 ? "Fixed time" : "No better hour nearby")}</div>`;
    why = `Below your cold line that day (${temp(s.line)}). Cover your hands, mouth and nose.`;
    acts = `<button class="plain" data-act="keep">Keep it</button>`;
  }
  return `<article class="errand" data-id="${e.id}"><header><h3>${esc(e.name)}</h3><button data-act="drop" aria-label="Remove ${esc(e.name)}">Remove</button></header>${body}<p class="why">${why}</p>${acts ? `<div class="acts2">${acts}</div>` : ""}</article>`;
}

const words = { none: "no symptoms", tingle: "tingling, numbness or pain", throat: "trouble swallowing or a tight jaw", breath: "trouble breathing or a tight chest" };
function lineCard(v) {
  const d = Math.max(0, Math.min(CYCLE_DAYS - 1, v.today));
  const q = interval(v.model, d), line = safeLine(state.logs, v.model, d, 0, state.infusion), n = state.logs.length;
  const yes = state.logs.filter((l) => l.reacted).length;
  const W = 400, H = 178, lo = -24, hi = 12;
  const px = (c) => 14 + ((Math.max(lo, Math.min(hi, c)) - lo) / (hi - lo)) * (W - 28);
  let curve = "";
  for (let c = lo; c <= hi; c += 1) curve += `${curve ? "L" : "M"}${px(c).toFixed(1)} ${(122 - 92 * chance(v.model, c, d)).toFixed(1)}`;
  let g = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${n} logged trips by feels-like temperature, ${yes} with symptoms">`;
  g += `<rect x="${px(q.low)}" y="22" width="${Math.max(2, px(q.high) - px(q.low))}" height="108" fill="#dbe7f4" rx="4"/>`;
  g += `<path d="M${px(line)} 20V132" stroke="#a63a1f" stroke-width="2.5" stroke-dasharray="7 5"/>`;
  g += `<path d="${curve}" fill="none" stroke="#12233f" stroke-width="2.6"/>`;
  const seen = {};
  for (const l of state.logs) {
    const k = `${Math.round(px(l.feels) / 11)}${l.reacted}`;
    seen[k] = (seen[k] ?? -1) + 1;
    const x = px(l.feels), y = l.reacted ? 30 + seen[k] * 12 : 122 - seen[k] * 12;
    g += l.reacted ? `<circle cx="${x}" cy="${y}" r="6" fill="#a63a1f"/>` : `<circle cx="${x}" cy="${y}" r="5" fill="#fff" stroke="#23599c" stroke-width="2.4"/>`;
  }
  for (const c of state.unit === "F" ? [0, 20, 40].map((f) => (f - 32) / 1.8) : [-20, -10, 0, 10]) g += `<text x="${px(c)}" y="152" text-anchor="middle" font-size="14" fill="#4b5b75">${temp(c)}</text>`;
  g += `<circle cx="20" cy="170" r="5.5" fill="#a63a1f"/><text x="31" y="175" font-size="14" fill="#17233a">symptoms</text><circle cx="118" cy="170" r="4.6" fill="#fff" stroke="#23599c" stroke-width="2.2"/><text x="129" y="175" font-size="14" fill="#17233a">no symptoms</text></svg>`;
  const learning = n < MIN_LOGS || !yes || yes === n;
  const note = learning
    ? `With ${n === 1 ? "1 trip" : `${n} trips`} logged, Warm Window assumes the cold will bother you and looks for the least cold hour. It needs a few trips that went well and a few that did not.`
    : `From your ${n} logged trips. Above this, the model expects symptoms on fewer than 1 trip in 5. Symptoms become as likely as not somewhere between ${temp(q.low)} and ${temp(q.high)} (shaded).`;
  return `<p class="big">${learning ? "Still learning" : temp(line)}</p><p>${learning ? `starting guess ${temp(line)} ` : ""}${v.today >= 0 && v.today < CYCLE_DAYS ? "feels-like, for today" : "feels-like"}</p>${g}<p class="fine">${note} Days further out get a higher line, because their forecast is less certain.</p>${v.today < 0 ? "" : `<p style="margin-top:.7rem"><button class="plain" type="button" id="logOther">Log a trip I already made</button></p>`}<details class="mine"><summary>My logged trips (${n})</summary><ul>${state.logs.map((l, i) => `<li>${shortDate(l.date)}, ${clock(l.hour)}, ${temp(l.feels)}: ${words[l.kind]} <button type="button" data-unlog="${i}" aria-label="Remove the log of ${shortDate(l.date)}">Remove</button></li>`).join("")}</ul><button type="button" class="plain" data-wipe>Delete everything on this device</button></details>`;
}

function askCard(v) {
  const x = v.past[0];
  if (undoLog) return `<h2>Logged</h2><p>${undoLog.text}</p><div><button class="plain" data-log="undo">Undo</button></div>`;
  if (!x) return "";
  const i = x.settled ? x.at : x.plannedIdx;
  return `<h2>How did it go?</h2><p><b>${esc(x.e.name)}</b>, ${weekday(dateAt(i))} at ${clock(i % 24)}${coldest(v.series, i, x.e.hours) == null ? "" : `, felt like ${temp(coldest(v.series, i, x.e.hours))}`}.</p>${answers(x.e.id)}`;
}
const answers = (id) => `<div class="acts2" data-id="${id}"><button class="plain" data-log="none">No cold symptoms</button><button class="plain" data-log="tingle">Tingling, numbness or pain</button><button class="plain" data-log="throat">Trouble swallowing, or a tight jaw</button><button class="plain" data-log="breath">Trouble breathing, throat closing, or a tight chest</button><button class="plain" data-log="skip">I did not go</button></div>`;

// ---------- render
function render() {
  const ready = state.infusion && state.place && state.weather;
  $("welcome").hidden = !!ready;
  $("app").hidden = !ready;
  $("openSetup").hidden = $("print").hidden = !ready;
  $("unit").textContent = state.unit === "F" ? "Show °C" : "Show °F";
  if (!ready) return;
  const v = view();
  $("exampleBar").hidden = !example;
  $("step").disabled = !!example && v.today >= CYCLE_DAYS - 1;
  $("dayline").textContent = `${state.place.name} · ${v.today < 0 ? "before your infusion" : v.today === 0 ? "infusion day" : `day ${v.today} after infusion`} · ${weekday(now().date)}, ${shortDate(now().date)}`;
  $("headline").textContent = headline(v);
  $("chart").innerHTML = chart(v);
  const box = $("chart").parentElement;
  if (box.scrollWidth > box.clientWidth) box.scrollLeft = Math.max(0, ((v.today - 0.4) / CYCLE_DAYS) * box.scrollWidth);
  $("errands").innerHTML = v.items.map((x) => errandCard(x, v)).join("") || `<p class="why">No errands ahead. Add one below.</p>`;
  $("line").innerHTML = lineCard(v);
  if (!$("ask").dataset.form) {
    $("ask").innerHTML = askCard(v);
    $("ask").hidden = !$("ask").innerHTML;
  }
  const keep = $("eday").value;
  const first = Math.max(0, v.today);
  $("eday").innerHTML = Array.from({ length: Math.max(0, CYCLE_DAYS - first) }, (_, k) => dateAt((first + k) * 24)).map((iso, k) => `<option value="${iso}">${first + k === v.today ? "Today" : weekday(iso, "short")}, ${shortDate(iso)}</option>`).join("");
  if (keep && [...$("eday").options].some((o) => o.value === keep)) $("eday").value = keep;
  $("add").hidden = !$("eday").options.length;
  save();
}
const hours = (a, b, pick) => Array.from({ length: b - a + 1 }, (_, k) => `<option value="${a + k}"${a + k === pick ? " selected" : ""}>${clock(a + k)}</option>`).join("");

// ---------- actions
function record(x, v, kind, index, name, len) {
  const feels = coldest(v.series, index, len);
  if (x) x.done = true;
  if (kind === "skip") undoLog = null;
  else if (feels == null) undoLog = null;
  else {
    const reacted = kind !== "none";
    state.logs.push({ name, date: dateAt(index), hour: index % 24, hours: len, day: Math.floor(index / 24), feels, reacted, kind, severe: kind === "throat" || kind === "breath", infusion: state.infusion });
    const d = Math.max(0, Math.min(13, v.today));
    const before = safeLine(state.logs.slice(0, -1), v.model, d, 0, state.infusion), after = safeLine(state.logs, learn(state.logs), d, 0, state.infusion);
    undoLog = { id: x?.id, text: Math.abs(after - before) < 0.3 ? `Your cold line stays near ${temp(after)}.` : `Your cold line moved from ${temp(before)} to ${temp(after)}.` };
  }
  if (kind === "throat" || kind === "breath") {
    const signs = `<p>The patient information for oxaliplatin says to get emergency help right away if you:</p><ul>${EMERGENCY.map((t) => `<li>${t}</li>`).join("")}</ul>`;
    $("urgent").innerHTML = `${kind === "breath" ? `<h2>Get emergency help now</h2>${signs}` : `<h2>Call your care team now</h2><p>Tell your doctor about trouble swallowing or a tight jaw right away.</p>${signs}`}<button class="plain" type="button" data-close>Close</button>`;
    $("urgent").hidden = false;
  }
}

$("errands").addEventListener("click", (ev) => {
  const act = ev.target.dataset?.act;
  if (!act) return;
  const id = ev.target.closest(".errand").dataset.id;
  const v = view();
  const x = v.items.find((i) => i.e.id === id);
  if (act === "take") x.e.chosen = x.s.index;
  if (act === "keep") x.e.keep = true;
  if (act === "undo") { delete x.e.chosen; delete x.e.keep; }
  if (act === "drop") state.errands = state.errands.filter((e) => e.id !== id);
  if (act === "ics") return calendar(x);
  render();
  (document.querySelector(`[data-id="${id}"] .acts2 button`) ?? $("ename")).focus({ preventScroll: true });
});
$("ask").addEventListener("click", (ev) => {
  const kind = ev.target.dataset?.log;
  if (!kind) return;
  const v = view();
  if (kind === "undo") {
    state.logs.pop();
    const e = state.errands.find((q) => q.id === undoLog.id);
    if (e) delete e.done;
    undoLog = null;
    $("urgent").hidden = true;
  } else if (kind === "cancel") {
    delete $("ask").dataset.form;
  } else if ($("ask").dataset.form) {
    if (idx($("lday").value, +$("lhour").value) + +$("llen").value > v.nowIdx) { $("lerr").hidden = false; return; }
    record(null, v, kind, idx($("lday").value, +$("lhour").value), "Other trip", +$("llen").value);
    delete $("ask").dataset.form;
  } else {
    const x = v.past.find((q) => q.e.id === ev.target.closest("[data-id]").dataset.id);
    record(x.e, v, kind, x.settled ? x.at : x.plannedIdx, x.e.name, x.e.hours);
  }
  render();
  if (undoLog && v.past.length > 1) setTimeout(() => { undoLog = null; render(); }, 5000);
});
$("urgent").addEventListener("click", (ev) => { if ("close" in (ev.target.dataset ?? {})) $("urgent").hidden = true; });
$("line").addEventListener("click", (ev) => {
  const { unlog, wipe } = ev.target.dataset ?? {};
  if (unlog != null) { state.logs.splice(+unlog, 1); undoLog = null; render(); $("line").querySelector("details").open = true; return; }
  if (wipe != null) {
    if (!confirm("Delete your dates, errands and logs from this device? This cannot be undone.")) return;
    if (!example) localStorage.removeItem(KEY);
    return leave();
  }
  if (ev.target.id !== "logOther") return;
  const v = view();
  const days = Array.from({ length: Math.max(0, Math.min(v.today, 13) + 1) }, (_, d) => dateAt(d * 24)).reverse();
  if (!days.length) return;
  undoLog = null;
  $("ask").dataset.form = "1";
  $("ask").hidden = false;
  $("ask").innerHTML = `<h2>Log a trip</h2><div class="pair"><label>Day <select id="lday">${days.map((iso) => `<option value="${iso}">${weekday(iso, "short")}, ${shortDate(iso)}</option>`).join("")}</select></label><label>Left at <select id="lhour">${hours(5, 22, 12)}</select></label></div><label>Time out <select id="llen"><option value="1">1 hour</option><option value="2">2 hours</option><option value="3">3 hours</option></select></label><p id="lerr" class="error" role="alert" hidden>That trip has not ended yet. Pick an earlier time.</p>${answers("other").replace('data-log="skip">I did not go', 'data-log="cancel">Cancel')}`;
  $("ask").scrollIntoView({ block: "center" });
  $("lday").focus();
});
$("add").addEventListener("submit", (ev) => {
  ev.preventDefault();
  if (!$("ename").value.trim()) return $("ename").focus();
  state.errands.push({ id: crypto.randomUUID?.() ?? String(Math.random()), name: $("ename").value.trim(), date: $("eday").value, hour: +$("ehour").value, hours: +$("elen").value, flex: +$("eflex").value });
  $("ename").value = "";
  undoLog = null;
  render();
});
$("unit").onclick = () => { state.unit = state.unit === "F" ? "C" : "F"; render(); };

function calendar({ e, at }) {
  const t = (i) => `${dateAt(i).replaceAll("-", "")}T${String(i % 24).padStart(2, "0")}0000`;
  const text = e.name.replace(/([\\;,])/g, "\\$1");
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Warm Window//EN", "BEGIN:VEVENT", `UID:${e.id}@warm-window`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, "")}`, `DTSTART:${t(at)}`, `DTEND:${t(at + e.hours)}`, `SUMMARY:${text}`, "DESCRIPTION:Gloves for the car door and other metal. Scarf over mouth and nose.", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([ics], { type: "text/calendar" })), download: "errand.ics" });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$("print").onclick = () => {
  const v = view(), d = Math.max(0, Math.min(13, v.today)), q = interval(v.model, d);
  $("sheet").innerHTML = `<h1>Cold symptoms after my infusions</h1><p>Last infusion: ${shortDate(state.infusion)}. Printed ${shortDate(now().date)}.${example ? " Example with a made-up patient." : ""}</p>
  <h2>Trips I logged</h2><table><tr><th>Infusion</th><th>Trip</th><th>Days after</th><th>Time</th><th>Felt like</th><th>Symptoms</th></tr>${state.logs.map((l) => `<tr><td>${shortDate(l.infusion)}</td><td>${shortDate(l.date)}</td><td>${l.day}</td><td>${clock(l.hour)}, ${l.hours} h</td><td>${temp(l.feels)}</td><td>${words[l.kind]}</td></tr>`).join("")}</table>
  ${state.logs.length ? `<p>Pattern in these logs: symptoms become as likely as not between ${temp(q.low)} and ${temp(q.high)} feels-like. This is a statistical estimate, not a clinical measure.</p>` : ""}
  <h2>Questions to ask</h2><ul><li>Are these symptoms what you expect at this point in my treatment?</li><li>How long did they last, and should that change anything?</li><li>Which symptoms should make me call before the next visit?</li><li>What if cold still bothers me more than two weeks after an infusion?</li></ul><p>The patient information for oxaliplatin says: "${REPORT}"</p>`;
  window.print();
};

// ---------- setup
$("open").innerHTML = hours(6, 12, 8);
$("close").innerHTML = hours(14, 22, 18);
$("ehour").innerHTML = hours(6, 20, 9);
$("tips").innerHTML = TIPS.map((t) => `<li>${t}</li>`).join("");
let picked = null, typing;
$("city").addEventListener("input", () => {
  picked = null;
  clearTimeout(typing);
  const q = $("city").value.trim();
  if (q.length < 2) { $("cityList").hidden = true; return; }
  typing = setTimeout(async () => {
    try {
      const xs = await findCity(q);
      if ($("city").value.trim() !== q) return;
      $("cityList").innerHTML = xs.map((x, i) => `<li><button type="button" data-i="${i}">${esc(x.name)}</button></li>`).join("") || `<li><button type="button" disabled>No city by that name</button></li>`;
      $("cityList").hidden = false;
      $("cityList").onclick = (ev) => {
        const x = xs[ev.target.dataset.i];
        if (!x) return;
        picked = x;
        $("city").value = x.name;
        $("cityList").hidden = true;
      };
    } catch { fail("City search is not answering. Check your connection and type the name again."); }
  }, 300);
});
const fail = (t) => { $("setupError").textContent = t; $("setupError").hidden = !t; };
$("setup").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  fail("");
  if (!picked) return fail("Choose your city from the list under the box.");
  const ago = dayNumber(new Date().toISOString().slice(0, 10)) - dayNumber($("infusion").value);
  if (ago > 14) return fail("That infusion was more than two weeks ago. Enter the next one.");
  if (ago < -14) return fail("The forecast reaches 15 days ahead. Come back closer to that date.");
  const btn = ev.submitter ?? $("setup").querySelector(".main");
  btn.disabled = true;
  btn.textContent = "Getting the forecast…";
  try {
    const weather = await getWeather(picked);
    const date = $("infusion").value, shift = state.infusion ? dayNumber(date) - dayNumber(state.infusion) : 0;
    if (shift) {
      // a small change is a corrected date, so this cycle's logs move with it; a big one is the next cycle
      if (Math.abs(shift) < 7) for (const l of state.logs) if (l.infusion === state.infusion) Object.assign(l, { infusion: date, day: l.day - shift });
      state.errands = state.errands.filter((e) => dayNumber(e.date) >= dayNumber(date) && dayNumber(e.date) < dayNumber(date) + CYCLE_DAYS);
      for (const e of state.errands) if (e.chosen != null) e.chosen -= shift * 24;
    }
    Object.assign(state, { infusion: $("infusion").value, place: picked, open: +$("open").value, close: +$("close").value, weather });
    render();
    scrollTo(0, 0);
  } catch { fail("The weather service did not answer. Try again in a minute."); }
  btn.disabled = false;
  btn.textContent = "Show my two weeks";
});
$("openSetup").onclick = () => {
  if (example) return leave();
  $("infusion").value = state.infusion;
  $("city").value = state.place.name;
  picked = state.place;
  $("open").value = state.open;
  $("close").value = state.close;
  $("welcome").hidden = false;
  $("app").hidden = true;
  $("back").hidden = false;
  $("infusion").focus();
};
$("back").onclick = render;

// ---------- example
$("example").onclick = async () => {
  const ex = await (await fetch("data/example.json")).json();
  const unit = state.unit;
  state = { ...blank(), ...ex.state, unit, weather: ex.weather };
  example = { now: ex.now };
  undoLog = null;
  render();
  scrollTo(0, 0);
};
$("step").onclick = () => {
  const next = isoOf(dayNumber(example.now.date) + 1);
  example.now = { date: next, hour: 19 };
  undoLog = null;
  render();
};
function leave() {
  example = null;
  undoLog = null;
  state = blank();
  load();
  render();
}
$("leave").onclick = leave;

// ---------- start
load();
render();
if (!$("welcome").hidden) {
  fetch("data/example.json").then((r) => r.json()).then((ex) => {
    const mine = state;
    state = { ...blank(), ...ex.state, unit: mine.unit, weather: ex.weather };
    example = { now: ex.now };
    $("preview").innerHTML = chart(view());
    state = mine;
    example = null;
  }).catch(() => {});
}
if (state.place && state.weather && Date.now() - state.weather.fetched > 36e5) {
  getWeather(state.place).then((w) => { if (!example) { state.weather = w; render(); } }).catch(() => {
    $("stale").textContent = `Could not refresh the forecast. Showing the one from ${new Date(state.weather.fetched).toLocaleString("en-US")}.`;
    $("stale").hidden = false;
  });
}
