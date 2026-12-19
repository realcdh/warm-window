// Warm Window engine. Pure functions, no DOM, no network.
// The browser app, the unit tests and the evaluation in eval/ all import this file.
//
// Model: an outing at feels-like temperature T, d days after the infusion, brings cold
// symptoms with probability  sigmoid((theta0 - ease * d - T) / spread).
//   theta0  feels-like temperature (C) where symptoms are a coin flip on infusion day
//   ease    how many degrees that point drops per day as the cycle goes on
//   spread  how gradual the change is
// All three are unknown for a new user, so we keep a grid of weights over them and
// update it with every logged outing.

export const CYCLE_DAYS = 14; // label: acute neuropathy "resolves within 14 days"
export const TARGET = 0.2; // an outing "clears the line" when at most 1 in 5 would bring symptoms
// Standard deviation (C) of forecast minus outcome for the coldest hour of an outing, by days
// ahead. Days 1-3: winter 2024-25, 20 cities. Days 4-7: same winter, 5 cities. eval/run.js prints
// both. Day 0 is a guess, and days 8+ reuse day 7, so the far end is a little too sure of itself.
export const FORECAST_SD = [1.5, 1.8, 2.3, 2.5, 3.2, 3.6, 4.3, 4.6];

const THETA = range(-25, 15, 0.5);
const EASE = [0, 0.4, 0.8, 1.2];
const SPREAD = [1, 2, 3.5];
const PRIOR_MEAN = 0;
const PRIOR_SD = 6;

function range(a, b, step) {
  const out = [];
  for (let x = a; x <= b + 1e-9; x += step) out.push(Math.round(x * 100) / 100);
  return out;
}
const sigmoid = (x) => 1 / (1 + Math.exp(-x));

export function forecastSd(daysAhead) {
  const i = Math.max(0, Math.min(FORECAST_SD.length - 1, Math.round(daysAhead)));
  return FORECAST_SD[i];
}

/** Weights over (theta0, ease, spread) given logs [{feels, day, reacted}]. */
export function learn(logs = []) {
  const cells = [];
  let max = -Infinity;
  for (const theta of THETA) {
    for (const ease of EASE) {
      for (const spread of SPREAD) {
        let lw = -0.5 * ((theta - PRIOR_MEAN) / PRIOR_SD) ** 2;
        for (const l of logs) {
          const p = sigmoid((theta - ease * l.day - l.feels) / spread);
          lw += Math.log(Math.min(1 - 1e-6, Math.max(1e-6, l.reacted ? p : 1 - p)));
        }
        if (lw > max) max = lw;
        cells.push({ theta, ease, spread, w: lw });
      }
    }
  }
  let sum = 0;
  for (const c of cells) sum += c.w = Math.exp(c.w - max);
  for (const c of cells) c.w /= sum;
  return cells.filter((c) => c.w > 1e-7);
}

const PRIOR = learn([]);

/** Chance of symptoms at feels-like T on cycle day d, averaged over what we don't know yet.
 *  sd widens the curve for forecast error (logistic-normal approximation). */
export function chance(model, T, day, sd = 0) {
  let p = 0;
  for (const c of model) {
    const k = Math.sqrt(1 + (Math.PI / 8) * (sd / c.spread) ** 2);
    p += c.w * sigmoid((c.theta - c.ease * day - T) / (c.spread * k));
  }
  return p;
}

/** The personal cold line on cycle day d: lowest feels-like temperature with chance <= target. */
export function coldLine(model, day, sd = 0, target = TARGET) {
  let lo = -45;
  let hi = 45;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (chance(model, mid, day, sd) > target) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** The line the app acts on: the learned line, held back in two cases.
 *  1. Before MIN_LOGS logs it never drops below the starting guess, so one lucky trip cannot lower it.
 *  2. After trouble breathing, swallowing or a tight jaw or chest, it cannot drop again in that cycle. */
export const MIN_LOGS = 4;
export function safeLine(logs, model, day, sd = 0, infusion = null) {
  let line = coldLine(model, day, sd);
  if (logs.length < MIN_LOGS) line = Math.max(line, coldLine(PRIOR, day, sd));
  const k = logs.findLastIndex((l) => l.severe && l.infusion === infusion);
  if (k >= 0) line = Math.max(line, coldLine(learn(logs.slice(0, k + 1)), day, sd));
  return line;
}

/** 80 % interval and median of the coin-flip temperature on cycle day d. */
export function interval(model, day) {
  const pts = model.map((c) => [c.theta - c.ease * day, c.w]).sort((a, b) => a[0] - b[0]);
  const at = (q) => {
    let acc = 0;
    for (const [x, w] of pts) if ((acc += w) >= q) return x;
    return pts[pts.length - 1][0];
  };
  return { low: at(0.1), mid: at(0.5), high: at(0.9) };
}

/** Coldest feels-like value met between hour index i and i + hours (both ends count). */
export function coldest(series, i, hours) {
  let m = Infinity;
  for (let k = i; k <= i + hours; k++) {
    const v = series[k];
    if (v == null || Number.isNaN(v)) return null;
    if (v < m) m = v;
  }
  return m;
}

/**
 * Suggest a time for one errand.
 * errand: { index, hours, flexDays } - index is the planned start, in hours from `series[0]`,
 *         where series[0] is local midnight of infusion day (cycle day 0).
 * opts:   { open, close } allowed local hours; { now } earliest usable hour index;
 *         { busy } hour ranges [start, end] already taken; { sdFor(dayAhead) }, { today } cycle day the plan is made on.
 * Rule:   1. If the planned time already clears the line, keep it.
 *         2. Otherwise take the smallest move that clears the line.
 *         3. If nothing clears it, take the smallest move within half a degree of the best
 *            margin, but only when it gains at least one degree.
 */
export function suggest(errand, series, model, opts = {}) {
  const { open = 8, close = 18, now = 0, today = 0, sdFor = forecastSd, lines = {}, busy = [] } = opts;
  const { index, hours, flexDays = 1 } = errand;
  const day0 = Math.floor(index / 24);
  const lineOn = (d) => (lines[d] ??= coldLine(model, d, sdFor(d - today)));
  const cand = (i) => {
    const day = Math.floor(i / 24);
    const feels = coldest(series, i, hours);
    if (feels == null) return null;
    return { index: i, day, feels, line: lineOn(day), margin: feels - lineOn(day), move: Math.abs(i - index) };
  };
  const planned = cand(index);
  if (!planned) return null;
  if (planned.margin >= 0) return { ...planned, planned, why: "clears" };
  const all = [];
  for (let d = day0 - flexDays; d <= day0 + flexDays; d++) {
    if (d < 0) continue;
    for (let h = open; h + hours <= close; h++) {
      const i = d * 24 + h;
      if (i < now || busy.some(([a, b]) => i < b && i + hours > a)) continue;
      const c = cand(i);
      if (c) all.push(c);
    }
  }
  const nearest = (xs) => xs.reduce((a, b) => (b.move < a.move || (b.move === a.move && b.margin > a.margin) ? b : a));
  const ok = all.filter((c) => c.margin >= 0);
  if (ok.length) return { ...nearest(ok), planned, why: "moved" };
  if (all.length) {
    const best = Math.max(...all.map((c) => c.margin));
    const pick = nearest(all.filter((c) => c.margin >= best - 0.5));
    if (pick.margin - planned.margin >= 1) return { ...pick, planned, why: "least-cold" };
  }
  return { ...planned, planned, why: "no-better" };
}
