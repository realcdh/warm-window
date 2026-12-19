// Evaluation. Imports the same engine the browser runs.
//   Part 1  forecast error by days ahead            (winter 2024-25, used to set FORECAST_SD)
//   Part 2  weather only, no patient model           (winter 2025-26)
//   Part 3  simulated patients on real weather        (winter 2025-26, winter not used for Part 1)
// The patients in Part 3 are simulated. Nothing here measures a health outcome.
import { readFileSync, writeFileSync } from "node:fs";
import cities from "./cities.js";
import { learn, chance, coldLine, coldest, suggest, interval, forecastSd, safeLine } from "../js/engine.js";

const load = (city, winter) => JSON.parse(readFileSync(new URL(`./data/${city.replace(" ", "_")}_${winter}.json`, import.meta.url)));
const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

// Small seeded generator so every run prints the same numbers.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 95 % bootstrap interval, resampling whole cities (days within a city are not independent). */
function cityCI(byCity, stat, seed = 1, n = 2000) {
  const r = rng(seed);
  const keys = Object.keys(byCity);
  const xs = [];
  for (let b = 0; b < n; b++) {
    const rows = [];
    for (let k = 0; k < keys.length; k++) rows.push(...byCity[keys[Math.floor(r() * keys.length)]]);
    xs.push(stat(rows));
  }
  xs.sort((a, b) => a - b);
  return [round(xs[Math.floor(n * 0.025)]), round(xs[Math.floor(n * 0.975)])];
}

const OPEN = 8, CLOSE = 18, FLEX = 1;

// ---------- Part 1
const LONG = ["Minneapolis", "Boston", "Denver", "Toronto", "Berlin"];
function forecastError() {
  const out = {};
  for (const lead of [1, 2, 3, 4, 5, 6, 7]) {
    const e = [];
    for (const c of lead <= 3 ? Object.keys(cities) : LONG) {
      const d = lead <= 3 ? load(c, "2024-25") : JSON.parse(readFileSync(new URL(`./data/long_${c}.json`, import.meta.url)));
      for (let day = 0; day < d.hours / 24; day++) {
        for (const h of [8, 11, 14, 16]) {
          const a = coldest(d.actual, day * 24 + h, 1);
          const f = coldest(d[`lead${lead}`], day * 24 + h, 1);
          if (a != null && f != null) e.push(f - a);
        }
      }
    }
    const m = mean(e);
    out[`lead${lead}`] = { n: e.length, bias: round(m), sd: round(Math.sqrt(mean(e.map((x) => (x - m) ** 2)))) };
  }
  return out;
}

/** What the planner sees two evenings before planned day p: lead 1 for p-1, lead 2 for p, lead 3 for p+1. */
function forecastView(d, startDay, p) {
  const s = new Array(CYCLE * 24).fill(null);
  for (let k = -1; k <= 1; k++) {
    const day = p + k;
    if (day < 0 || day >= CYCLE) continue;
    for (let h = 0; h < 24; h++) s[day * 24 + h] = d[`lead${k + 2}`][(startDay + day) * 24 + h];
  }
  return s;
}
const CYCLE = 14;

// ---------- Part 2: errands on real weather. Midday and warmest use no patient information.
const policies = {
  "as planned": (e) => ({ index: e.index }),
  "same day, 1 pm": (e) => ({ index: Math.floor(e.index / 24) * 24 + 13 }),
  "warmest time within a day": (e, f) => {
    let best = null;
    const p = Math.floor(e.index / 24);
    for (let day = p - FLEX; day <= p + FLEX; day++) for (let h = OPEN; h + e.hours <= CLOSE; h++) {
      const i = day * 24 + h;
      if (i < 0) continue;
      const v = coldest(f, i, e.hours);
      if (v != null && (!best || v > best.v)) best = { index: i, v };
    }
    return best ?? { index: e.index };
  },
  // The fair version of the same idea: do not move for half a degree.
  "near-warmest, smallest move": (e, f) => {
    const xs = [];
    const p = Math.floor(e.index / 24);
    for (let day = p - FLEX; day <= p + FLEX; day++) for (let h = OPEN; h + e.hours <= CLOSE; h++) {
      const i = day * 24 + h;
      const v = i < 0 ? null : coldest(f, i, e.hours);
      if (v != null) xs.push({ index: i, v, move: Math.abs(i - e.index) });
    }
    if (!xs.length) return { index: e.index };
    const top = Math.max(...xs.map((x) => x.v));
    return xs.filter((x) => x.v >= top - 0.5).reduce((a, b) => (b.move < a.move ? b : a));
  },
};
function weatherOnly() {
  const rows = Object.fromEntries(Object.keys(policies).map((k) => [k, {}]));
  const r = rng(7);
  for (const c of Object.keys(cities)) {
    const d = load(c, "2025-26");
    for (let t = 0; t < 400; t++) {
      const startDay = Math.floor(r() * (d.hours / 24 - CYCLE));
      const hours = r() < 0.5 ? 1 : 2;
      const e = { index: (1 + Math.floor(r() * 12)) * 24 + OPEN + Math.floor(r() * (CLOSE - OPEN - hours + 1)), hours };
      const f = forecastView(d, startDay, Math.floor(e.index / 24));
      const truth = d.actual.slice(startDay * 24, (startDay + CYCLE) * 24);
      for (const [name, pol] of Object.entries(policies)) {
        const pick = pol(e, f);
        (rows[name][c] ??= []).push({ feels: coldest(truth, pick.index, hours), move: Math.abs(pick.index - e.index) });
      }
    }
  }
  const out = {};
  for (const [name, by] of Object.entries(rows)) {
    const all = Object.values(by).flat();
    const below = (x) => 100 * mean(x.map((o) => (o.feels < -5 ? 1 : 0)));
    out[name] = { n: all.length, meanFeels: round(mean(all.map((o) => o.feels))), pctBelowMinus5: round(below(all), 1), ci: cityCI(by, below), meanMoveHours: round(mean(all.map((o) => o.move)), 1) };
  }
  return out;
}

// ---------- Part 3
const sig = (x) => 1 / (1 + Math.exp(-x));
const truths = {
  // same family as the model
  matched: (r) => {
    const theta = -14 + 22 * r(), ease = r(), spread = 1 + 2 * r();
    return { theta, p: (T, day) => sig((theta - ease * day - T) / spread) };
  },
  // different family: hard step, fast exponential easing, 1 in 10 logs wrong
  mismatched: (r) => {
    const theta = -14 + 22 * r(), drop = 10 * r(), tau = 2 + 4 * r();
    return { theta, p: (T, day) => (T < theta - drop * (1 - Math.exp(-day / tau)) ? 0.9 : 0.1) };
  },
};
const ERRANDS = 6, CYCLES = 6, PATIENTS = 40;

function simulate(kind) {
  const names = ["as planned", "same day, 1 pm", "warmest time within a day", "near-warmest, smallest move", "fixed line at 0 C", "Warm Window"];
  const rows = Object.fromEntries(names.map((n) => [n, {}]));
  const lineErr = Array.from({ length: CYCLES + 1 }, () => []);
  const cover = Array.from({ length: CYCLES + 1 }, () => []);
  Object.keys(cities).forEach((c, ci) => {
    const d = load(c, "2025-26");
    for (let k = 0; k < PATIENTS; k++) {
      const r = rng(1000 * ci + k + (kind === "matched" ? 0 : 500000));
      const who = truths[kind](r);
      const plan = [];
      for (let cyc = 0; cyc < CYCLES; cyc++) {
        const days = [...Array(12).keys()].map((x) => x + 1).sort(() => r() - 0.5).slice(0, ERRANDS).sort((a, b) => a - b);
        for (const day of days) {
          const hours = r() < 0.5 ? 1 : 2;
          plan.push({ cyc, index: day * 24 + OPEN + Math.floor(r() * (CLOSE - OPEN - hours + 1)), hours, flexDays: FLEX, u: r() });
        }
      }
      for (const name of names) {
        let logs = [];
        let model = learn([]);
        let cyc = -1;
        for (const e of plan) {
          if (name === "Warm Window" && e.cyc !== cyc) {
            const q = interval(model, 0);
            const trueMid = who.theta;
            lineErr[e.cyc].push(Math.abs(q.mid - trueMid));
            cover[e.cyc].push(trueMid >= q.low && trueMid <= q.high ? 1 : 0);
          }
          cyc = e.cyc;
          const start = e.cyc * CYCLE;
          const p = Math.floor(e.index / 24);
          const f = forecastView(d, start, p);
          const truth = d.actual.slice(start * 24, (start + CYCLE) * 24);
          const opts = { open: OPEN, close: CLOSE, today: p - 2 };
          let pick;
          if (policies[name]) pick = policies[name](e, f);
          else if (name === "fixed line at 0 C") pick = suggest(e, f, model, { ...opts, lines: new Proxy({}, { get: () => 0 }) });
          else {
            const lines = {};
            for (let d = p - FLEX; d <= p + FLEX; d++) lines[d] = safeLine(logs, model, d, forecastSd(d - opts.today));
            pick = suggest(e, f, model, { ...opts, lines });
          }
          const feels = coldest(truth, pick.index, e.hours);
          const day = Math.floor(pick.index / 24);
          const reacted = e.u < who.p(feels, day); // same random draw for every policy
          (rows[name][c] ??= []).push({ cyc: e.cyc, reacted, move: Math.abs(pick.index - e.index), otherDay: day !== Math.floor(e.index / 24), theta: who.theta });
          if (name === "Warm Window") {
            logs.push({ feels, day, reacted });
            model = learn(logs);
          }
        }
      }
    }
  });
  const pct = (x) => 100 * mean(x.map((o) => (o.reacted ? 1 : 0)));
  const mv = (x) => mean(x.map((o) => o.move));
  const moved = (x) => 100 * mean(x.map((o) => (o.move ? 1 : 0)));
  const out = { patients: PATIENTS * 20, outingsPerPolicy: PATIENTS * 20 * ERRANDS * CYCLES, policies: {}, byCycle: {}, bySensitivity: {} };
  for (const n of names) {
    const all = Object.values(rows[n]).flat();
    out.policies[n] = { pctWithSymptoms: round(pct(all), 1), ci: cityCI(rows[n], pct), pctMoved: round(moved(all), 1), pctOtherDay: round(100 * mean(all.map((o) => (o.otherDay ? 1 : 0))), 1), moveCi: cityCI(rows[n], mv), meanMoveHours: round(mv(all), 1) };
    out.byCycle[n] = [...Array(CYCLES).keys()].map((k) => { const x = all.filter((o) => o.cyc === k); return { symptoms: round(pct(x), 1), moveHours: round(mv(x), 1) }; });
    out.bySensitivity[n] = [[-14, -7], [-7, 0], [0, 8]].map(([a, b]) => { const x = all.filter((o) => o.theta >= a && o.theta < b); return { thetaFrom: a, thetaTo: b, symptoms: round(pct(x), 1), moveHours: round(mv(x), 1) }; });
  }
  // Paired differences (same patients, same errands, same random draws), cities resampled.
  const diff = (other) => {
    const by = {};
    for (const c of Object.keys(cities)) by[c] = rows["Warm Window"][c].map((o, i) => ({ ds: (o.reacted ? 1 : 0) - (rows[other][c][i].reacted ? 1 : 0), dm: o.move - rows[other][c][i].move }));
    const all = Object.values(by).flat();
    const ds = (x) => 100 * mean(x.map((o) => o.ds)), dm = (x) => mean(x.map((o) => o.dm));
    return { symptomsPoints: round(ds(all)), symptomsCi: cityCI(by, ds), moveHours: round(dm(all)), moveCi: cityCI(by, dm) };
  };
  out.warmWindowMinus = Object.fromEntries(names.slice(0, -1).map((n) => [n, diff(n)]));
  out.lineErrorByCycle = lineErr.slice(0, CYCLES).map((x) => round(mean(x)));
  out.coverage80ByCycle = cover.slice(0, CYCLES).map((x) => round(100 * mean(x), 1));
  return out;
}

const results = { part1_forecastError_winter2024_25: forecastError(), part2_weatherOnly_winter2025_26: weatherOnly(), part3_simulated_matched: simulate("matched"), part3_simulated_mismatched: simulate("mismatched") };
writeFileSync(new URL("./results.json", import.meta.url), JSON.stringify(results, null, 1));
console.log(JSON.stringify(results, null, 1));
