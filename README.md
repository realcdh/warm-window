# Warm Window

Plans winter errands for people on oxaliplatin, and learns how much cold each person can take.

Oxaliplatin is given for colon and rectal cancer. After an infusion, cold air and cold metal can set off tingling, numbness or pain in the hands, mouth and throat. The FDA label says this acute neuropathy appears within hours to two days, resolves within 14 days, often comes back with the next dose, and was seen in about 56% of patients given oxaliplatin with fluorouracil and leucovorin.

It is worse in winter. At a Danish hospital, 17 of 31 winter patients (55%) already had their oxaliplatin dose modified in the second cycle, against 4 patients (13%) in summer ([Altaf et al., 2014](https://pubmed.ncbi.nlm.nih.gov/25012613/)).

Patients have two tools today. A leaflet says to avoid the cold. A weather app shows the temperature. Neither can say whether Tuesday at 11 is better than Monday at 8 for this person, or how cold is too cold for them. Warm Window answers both. Phone-based symptom reporting during oxaliplatin treatment has been tried in a Swedish study ([Drott et al., 2018](https://pubmed.ncbi.nlm.nih.gov/30339148/)); we found no tool that joins those reports to a forecast.

![The two-week view](docs/app.png)

## What it does

1. You enter the infusion date, your city, and the errands you have.
2. For each errand it looks at the hourly feels-like forecast and proposes the **smallest change** that gets you above your cold line. If your plan is already above it, it tells you to leave it alone.
3. After each trip it asks one question: how did it go? One tap.
4. Your cold line moves. The next suggestions use the new line.

It also makes a one-page log for your care team, exports an errand to your calendar, quotes the cold-weather advice in the FDA-approved patient information, and shows when that document says to get emergency help.

## Run it

```
npm start            # http://localhost:8123, needs only python3
npm test             # engine and quotation tests, Node 20 or later
python3 test/e2e.py  # whole loop in a browser, needs playwright
npm run eval         # reproduces every number below, about 2 minutes
```

There is no build step, server, account or key. On the first screen, "Try it with an example patient" loads a made-up patient on the real Minneapolis forecast of December 20, 2026, and "Go to the next day" walks through the loop.

## How the cold line is learned

The chance of symptoms on a trip is modelled as

```
sigmoid((theta0 - ease * day - T) / spread)
```

where `T` is the coldest feels-like hour of the trip and `day` counts from the infusion. `theta0` is the temperature where symptoms are a coin flip on infusion day, `ease` is how fast that point drops as the cycle goes on, and `spread` is how gradual the change is. Nobody knows these for a new patient, and the label gives no temperature, so the app keeps a weight for each of 972 combinations and updates all of them after every log. This is plain Bayesian updating on a grid, and it runs in a few milliseconds on a phone.

The cold line for a day is the lowest temperature at which the averaged chance is 20% or less, with forecast error added in. With no logs the prior is wide, the line sits high, and the app looks for the least cold hour. As logs come in, it moves you less.

Two rules sit on top of the model. The line cannot drop below the starting guess until four trips are logged, so one lucky trip cannot lower it. After a log with trouble breathing, trouble swallowing, or a tight jaw or chest, the line cannot drop again in that cycle, and the app shows when to get emergency help.

The code is in [`js/engine.js`](js/engine.js). The evaluation imports that same file.

## Results

**Read this first.** The forecasts are the ones that were published. They are scored against Open-Meteo's later weather-model values, not against weather stations. The patients in the second table are simulated. Nothing here shows a benefit in real patients.

Forecasts are what Open-Meteo published one to three days ahead for 20 cities. Forecast error was measured on winter 2024-25, and the tables use winter 2025-26. Each errand is planned two evenings before, may move by one day either way, and must fit between 8 am and 6 pm.

Weather only, 8,000 errands:

| Rule | Trips below -5 °C feels-like | Average move |
|---|---|---|
| Go as planned | 55.1% | 0 h |
| Same day, 1 pm | 51.5% | 2.4 h |
| Warmest time within a day | 35.9% | 19.5 h |

Moving an errand to 1 pm barely helps. Being willing to change the day does.

800 simulated patients, six cycles, 28,800 trips per rule:

![Trips with symptoms and errands moved, by rule](docs/results.png)

| Rule | Trips with symptoms | Errands moved | Average move |
|---|---|---|---|
| Go as planned | 50.2% | 0% | 0 h |
| Same day, 1 pm | 46.5% | 89.1% | 2.4 h |
| Warmest time within a day | 36.8% | 97.3% | 18.9 h |
| Near-warmest, smallest move | 37.2% | 91.1% | 16.7 h |
| Fixed line at 0 °C | 38.9% | 66.9% | 12.1 h |
| **Warm Window** | **38.5%** | **60.8%** | **11.1 h** |

Against going as planned, that is 11.8 points fewer trips with symptoms (95% interval 9.4 to 13.9, resampling cities).

The simulated patients follow the same kind of model the app learns, so this table is a favourable test. The last point below uses patients who do not.

What the table does not flatter:

- Always chasing the warmest hour gives slightly fewer symptoms than Warm Window, by 1.3 to 1.7 points. Warm Window's gain is that it disturbs 61% of errands and not 91 to 97%.
- A fixed line at 0 °C does as well on symptoms. The learned line pays off for people who tolerate cold: 7.4 hours of moving per errand against 12.0, with 14.1% of trips bringing symptoms against 12.9%. The most sensitive third gets moved more (14.2 hours against 12.0) and still has symptoms on 64% of trips.
- When simulated patients do not follow the model (a hard threshold, faster easing, one log in ten wrong), symptoms still fall, to 38.4% from 49.0%. But the saving over a fixed 0 °C line all but vanishes: 11.9 hours of moving against 12.1 (95% interval of the difference -0.9 to +0.6). Learning the line is worth it only to the extent that people behave roughly like the model. The app's 80% range is then too narrow: it contains the true value about 64% of the time after six cycles.

The full output is in [`eval/results.json`](eval/results.json).

## Limits

- Not medical advice, and not tested with patients. It never suggests changing a dose or a treatment date.
- Feels-like temperature covers air and wind. It says nothing about a cold door handle or a freezer, so the glove advice stays on screen.
- The range of simulated sensitivities is an assumption. No published distribution was found to copy.
- Sensitivity may change as treatment adds up. The model assumes each cycle starts the same.
- Symptoms that last more than two weeks are a different problem, and the app only says to call the care team.
- Forecasts beyond seven days get the seven-day error, which is too optimistic.
- The grid allows 20% as its target everywhere. Some people will want less.

## Privacy

Dates, errands and logs stay in the browser's local storage. Two requests leave the page: the city name you type goes to Open-Meteo's search, and a position rounded to 0.1 degree goes to its forecast. `test/e2e.py` checks this.

## Sources

- Oxaliplatin injection label and Patient Information, openFDA set id `11377169-7986-45b1-8298-6f0533efa3c3`. The sentences used are in `test/label_source.txt`, and a test fails if a quotation drifts.
- Weather, forecasts and city search: [Open-Meteo](https://open-meteo.com/), CC BY 4.0. Files in `eval/data` and `data/example.json` are derived from its API.
- Typeface: Atkinson Hyperlegible Next, SIL Open Font License 1.1, in `fonts/`.

## How it was built

Written during the CodeTheCure Winter Hackathon (December 19, 2026 to January 6, 2027) by Donghyun Cheon, a student at Sejong University, with Claude Code as a coding assistant. A week before the start, a separate feasibility check was run on public Open-Meteo data. None of its code is in this repository. Some of the raw weather files it downloaded were converted and reused in `eval/data`, and `npm run eval:fetch` downloads them again.

MIT license.
