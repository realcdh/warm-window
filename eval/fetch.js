// Downloads what the forecast said 1, 2 and 3 days earlier, and what then happened,
// hour by hour, for two winters. Source: Open-Meteo Previous Runs API (CC BY 4.0), no key.
import { existsSync, writeFileSync } from "node:fs";
import cities from "./cities.js";

const WINTERS = { "2024-25": ["2024-12-01", "2025-02-28"], "2025-26": ["2025-12-01", "2026-02-28"] };
const VARS = ["apparent_temperature", ...[1, 2, 3].map((d) => `apparent_temperature_previous_day${d}`)];

for (const [city, [lat, lon]] of Object.entries(cities)) {
  for (const [winter, [start, end]] of Object.entries(WINTERS)) {
    const file = new URL(`./data/${city.replace(" ", "_")}_${winter}.json`, import.meta.url);
    if (existsSync(file)) continue;
    const q = new URLSearchParams({ latitude: lat, longitude: lon, start_date: start, end_date: end, hourly: VARS.join(","), timezone: "auto" });
    const r = await fetch(`https://previous-runs-api.open-meteo.com/v1/forecast?${q}`);
    if (!r.ok) throw new Error(`${city} ${winter}: HTTP ${r.status} ${await r.text()}`);
    const { hourly } = await r.json();
    writeFileSync(file, JSON.stringify({ city, winter, start, hours: hourly.time.length, actual: hourly[VARS[0]], lead1: hourly[VARS[1]], lead2: hourly[VARS[2]], lead3: hourly[VARS[3]] }));
    console.log(city, winter, hourly.time.length, "nulls", hourly[VARS[3]].filter((x) => x == null).length);
    await new Promise((s) => setTimeout(s, 400));
  }
}

// Forecast error 4 to 7 days ahead, five cities, first winter only (sets the tail of FORECAST_SD).
for (const city of ["Minneapolis", "Boston", "Denver", "Toronto", "Berlin"]) {
  const file = new URL(`./data/long_${city}.json`, import.meta.url);
  if (existsSync(file)) continue;
  const [lat, lon] = cities[city];
  const v = ["apparent_temperature", ...[4, 5, 6, 7].map((d) => `apparent_temperature_previous_day${d}`)];
  const q = new URLSearchParams({ latitude: lat, longitude: lon, start_date: "2024-12-01", end_date: "2025-02-28", hourly: v.join(","), timezone: "auto" });
  const r = await fetch(`https://previous-runs-api.open-meteo.com/v1/forecast?${q}`);
  if (!r.ok) throw new Error(`${city}: HTTP ${r.status}`);
  const { hourly } = await r.json();
  writeFileSync(file, JSON.stringify({ city, hours: hourly.time.length, actual: hourly[v[0]], lead4: hourly[v[1]], lead5: hourly[v[2]], lead6: hourly[v[3]], lead7: hourly[v[4]] }));
  console.log(city, "leads 4-7");
}
