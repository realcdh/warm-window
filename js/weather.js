// Open-Meteo, no key. Positions are rounded to 0.1 degree (about 11 km) before they leave the page.
export async function findCity(name) {
  const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=5&language=en&name=${encodeURIComponent(name)}`);
  if (!r.ok) throw new Error("search");
  const { results = [] } = await r.json();
  return results.map((x) => ({ name: [x.name, x.admin1, x.country_code].filter(Boolean).join(", "), lat: Math.round(x.latitude * 10) / 10, lon: Math.round(x.longitude * 10) / 10 }));
}

export async function getWeather({ lat, lon }) {
  const q = new URLSearchParams({ latitude: lat, longitude: lon, hourly: "apparent_temperature", past_days: 14, forecast_days: 16, timezone: "auto" });
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`);
  if (!r.ok) throw new Error("weather");
  const j = await r.json();
  return { start: j.hourly.time[0].slice(0, 10), offset: j.utc_offset_seconds, feels: j.hourly.apparent_temperature, fetched: Date.now() };
}

export const dayNumber = (iso) => Math.round(Date.parse(iso + "T00:00Z") / 864e5);

/** Hourly feels-like values for the 14 days that start at local midnight of the infusion day. */
export function cycleSeries(weather, infusion, days = 14) {
  const from = (dayNumber(infusion) - dayNumber(weather.start)) * 24;
  return Array.from({ length: days * 24 }, (_, i) => weather.feels[from + i] ?? null);
}
