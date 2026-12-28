# Voice receptionist for a plumbing and HVAC company

**Self-made demo. Not client work.** Pipwell Plumbing & Air, its people, towns, prices and diary are invented. No phone line is connected. Replies come from written rules, not from an AI model.

Open `docs/` from any static host, or run `npm start` and open http://127.0.0.1:4107. It must be served over http, not opened by double click.

## What it does

- Burst pipe, sewage, no heat, no water: alerts the on-call technician first, then takes the address, name and phone and books the next urgent slot.
- Normal work (AC or furnace tune-up, water heater, drain, faucet and so on): offers only free windows from the sample diary, and checks again when saving.
- "Let me talk to a person": transfers at once, at any point.
- Gas smell, fire, carbon monoxide: the safety line first, then the alert, then the address and the transfer.
- Prices: three are on file (`docs/js/core/data.js`). For the rest it says a person will tell you.
- Reads everything back. Nothing is saved until the caller says yes.

## Files

- `docs/js/core/` the call rules, `docs/js/calls/` the scripted calls and the scorer, `docs/js/app.js` the page
- `docs/audio/` 3 recorded sample calls, one mp3 per line. `tools/audio-script.mjs` writes the script from the engine's real replies.

## Voices

The voices are computer made with **Kokoro 82M (Apache License 2.0)**, run on a PC. No real person was recorded. Font: Barlow, SIL Open Font License, copy in `docs/fonts/`.

## Tests

| Command | What it does |
|---|---|
| `npm test` | unit tests, including a check that every recording matches the engine's words |
| `npm run eval` | 20 main calls (clean and rough text) and 10 new calls, writes `docs/tests.json` |
| `npm run browser` | page checks in installed Chrome at desktop, tablet and 375 px, saves `shots/` |

The 10 new calls were written after the rules were finished and run once before any fix: **7 of 10 worked the first time**, and 1 of the 3 failures was late to alert the on-call technician (water through a living room ceiling). All 10 pass now. The first run is in `eval/first-run.json`.

The danger word rules come from an older project of the same author, with 140 test sentences. New wordings will still be missed. A real line needs a second check.

## Not tested, not real

- No phone line, no speech recognition, no real callers, accents or noise.
- The alert, the transfer, the diary and the job tickets are simulated and vanish on reload.
- US English and US numbers only. Checked in Chrome only.
- The safety wording follows public guidance, but nobody qualified has approved it: https://portal.ct.gov/pura/gas-pipeline-safety/what-to-do-if--you-smell-natural-gas
