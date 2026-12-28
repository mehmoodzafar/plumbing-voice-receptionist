// npm run eval : plays every scripted call. Add "first" to save the first run of the new calls.
import fs from 'node:fs';
import { CALLS } from '../docs/js/calls/calls.js';
import { scoreSet } from '../docs/js/calls/score.js';

const at = (p) => new URL(p, import.meta.url);
const NEW = fs.existsSync(at('../docs/js/calls/new-calls.js')) ? (await import('../docs/js/calls/new-calls.js')).NEW_CALLS : [];
const slim = (r) => ({ calls: r.calls, passed: r.passed, alertCorrect: r.alertCorrect, wrongFacts: r.wrongFacts, failed: r.results.filter((x) => !x.success).map((x) => ({ id: x.id, problems: x.problems })) });
const sets = { main: slim(scoreSet(CALLS)), rough: slim(scoreSet(CALLS, { style: 'rough' })), new: slim(scoreSet(NEW)) };
if (process.argv[2] === 'first') fs.writeFileSync(at('./first-run.json'), JSON.stringify(sets.new, null, 1));
const first = JSON.parse(fs.readFileSync(at('./first-run.json'), 'utf8'));
fs.writeFileSync(at('../docs/tests.json'), JSON.stringify({ first: { calls: first.calls, passed: first.passed }, main: { calls: sets.main.calls, passed: sets.main.passed }, new: { calls: sets.new.calls, passed: sets.new.passed } }));
console.log(JSON.stringify(sets, null, 1));
if (Object.values(sets).some((x) => x.passed !== x.calls)) process.exitCode = 1;
