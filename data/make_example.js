// Builds data/example.json: a made-up patient on a real forecast.
// usage: node data/make_example.js <open-meteo snapshot.json>   ({start, offset, feels})
import { readFileSync, writeFileSync } from "node:fs";
import { coldest } from "../js/engine.js";

const weather = { ...JSON.parse(readFileSync(process.argv[2])), fetched: Date.parse("2026-12-20T15:00Z") };
const at = (date, hour) => Math.round((Date.parse(date + "T00:00Z") - Date.parse(weather.start + "T00:00Z")) / 36e5) + hour;
const trip = (name, date, hour, hours, kind) => ({ name, date, hour, hours, day: Math.round(at(date, 0) / 24) - Math.round(at("2026-12-04", 0) / 24), feels: coldest(weather.feels, at(date, hour), hours), reacted: kind !== "none", kind, infusion: "2026-12-04" });
const errand = (id, name, date, hour, hours, flex) => ({ id, name, date, hour, hours, flex });
const state = {
  place: { name: "Minneapolis, Minnesota, US", lat: 45, lon: -93.3 },
  infusion: "2026-12-18",
  open: 8,
  close: 18,
  logs: [
    trip("Walk", "2026-12-06", 16, 1, "tingle"),
    trip("Bus to work", "2026-12-07", 8, 1, "tingle"),
    trip("Lunch", "2026-12-08", 12, 1, "none"),
    trip("Bus to work", "2026-12-09", 8, 1, "tingle"),
    trip("Post office", "2026-12-11", 9, 1, "none"),
    trip("Groceries", "2026-12-12", 10, 2, "none"),
    trip("Library", "2026-12-14", 12, 1, "none"),
    trip("Bus to work", "2026-12-16", 8, 1, "tingle"),
  ],
  errands: [
    errand("e1", "Pharmacy pickup", "2026-12-21", 8, 1, 1),
    errand("e2", "School concert", "2026-12-23", 16, 2, -1),
    errand("e3", "Family visit", "2026-12-25", 9, 2, 1),
    errand("e4", "Haircut", "2026-12-30", 9, 1, 1),
  ],
};
writeFileSync(new URL("./example.json", import.meta.url), JSON.stringify({ now: { date: "2026-12-20", hour: 9 }, state, weather }));
