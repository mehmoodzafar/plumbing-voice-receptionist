// Writes tools/audio-script.json: the 3 sample calls with the engine's real replies.
import fs from 'node:fs';
import { SAMPLES } from '../docs/js/calls/calls.js';
import { sampleLines } from '../docs/js/calls/score.js';

const out = {};
for (const c of SAMPLES) {
  out[c.id] = sampleLines(c).map(({ who, text }) => {
    const say = text.replace(/\b202 555 (\d{4})\b/g, (_, d) => `2 0 2, 5 5 5, ${[...d].join(' ')}`)
      .replace(/\d(?: \d){2,3}(?:, \d(?: \d){2,3})*/g, (d) => d.replace(/\d/g, (x) => ['oh', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][x]))
      .replace(/\b418\b/g, 'four eighteen').replace(/\b27\b/g, 'twenty seven').replace(/\b129\b/g, 'a hundred and twenty nine')
      .replace(/\b(\d{1,2}) (AM|PM)\b/g, (_, h, m) => `${h} ${m[0]}.M.`).replaceAll('M..', 'M.').replace(/J (?=four|\d)/g, 'J, ');
    return say === text ? { who, text } : { who, text, say };
  });
  console.log(c.id, out[c.id].reduce((a, l) => a + l.text.split(' ').length, 0), 'words');
}
fs.writeFileSync(new URL('./audio-script.json', import.meta.url), JSON.stringify(out, null, 1));
