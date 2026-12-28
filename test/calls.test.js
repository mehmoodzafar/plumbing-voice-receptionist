import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CALLS, DAY, NIGHT, SAMPLES } from '../docs/js/calls/calls.js';
import { NEW_CALLS } from '../docs/js/calls/new-calls.js';
import { sampleLines, scoreCall, wrongFacts } from '../docs/js/calls/score.js';
import { createAgent } from '../docs/js/core/agent.js';
import { createStore, createTools } from '../docs/js/core/tools.js';
import { ISSUES, SAFETY } from '../docs/js/core/data.js';

const start = (at = DAY, o = {}) => { const now = () => new Date(at); const store = createStore(); const agent = createAgent({ now, tools: createTools({ store, now }), ...o }); agent.start(); return { store, agent, say: (t) => agent.hear(t).say.map((x) => x.text).join(' ') }; };
const BOOK = ['my faucet is broken', 'the first one', '12 Alder Court', 'Dana Whitfield', '202 555 0142'];

for (const style of ['clean', 'rough']) test(`main calls, ${style} text`, () => { for (const c of CALLS) { const r = scoreCall(c, { style }); assert.ok(r.success, `${c.id}: ${r.problems.join('; ')}`); } });
test('new calls, after the fixes', () => { for (const c of NEW_CALLS) { const r = scoreCall(c); assert.ok(r.success, `${c.id}: ${r.problems.join('; ')}`); } });
test('recorded voices match what the engine says today', () => {
  const rec = JSON.parse(fs.readFileSync(new URL('../docs/audio/audio.json', import.meta.url), 'utf8'));
  for (const c of SAMPLES) {
    assert.deepEqual(rec[c.id].map((l) => [l.who, l.text]), sampleLines(c).map((l) => [l.who, l.text]), c.id);
    for (const l of rec[c.id]) assert.ok(fs.statSync(new URL(`../docs/audio/${l.file}`, import.meta.url)).size > 1000);
  }
});
test('nothing is saved before the caller says yes', () => { const { store, agent } = start(); for (const l of BOOK) agent.hear(l); assert.equal(store.jobs.length, 0); agent.hear('yes'); assert.equal(store.jobs.length, 1); });
test('a yes said before hearing the details does not count', () => { const { store, agent, say } = start(); for (const l of BOOK) agent.hear(l); agent.interrupted({ heard: 'Let me read' }); assert.match(say('yes'), /cut off/); assert.equal(store.jobs.length, 0); });
test('a window taken during the call is not double booked', () => { const { store, agent, say } = start(); for (const l of BOOK) agent.hear(l); const x = agent.state.slots; store.jobs.push({ urgent: false, date: x.date, time: x.time }); assert.match(say('yes'), /just taken/); assert.equal(store.jobs.length, 1); });
test('"yes, except the phone number" does not save', () => { const { store, agent, say } = start(); for (const l of BOOK) agent.hear(l); assert.match(say('yes, except the phone number'), /right phone number/); assert.equal(store.jobs.length, 0); });
test('a person is reached from any point of a call, day or night', () => { for (const at of [DAY, NIGHT]) for (let i = 0; i <= BOOK.length; i++) { const { agent } = start(at); for (const l of BOOK.slice(0, i)) agent.hear(l); assert.equal(agent.hear('let me talk to a person').outcome, 'human_transfer', `after ${i}`); } });
test('gas in the middle of a booking: safety line first, not interruptible, booking stops', () => { const { store, agent } = start(); for (const l of BOOK.slice(0, 3)) agent.hear(l); const r = agent.hear('wait, I smell gas'); assert.deepEqual(r.say[0], { text: SAFETY.gas.line, interruptible: false }); assert.equal(store.alerts[0].kind, 'gas'); assert.equal(store.alerts[0].place, '12 Alder Court'); assert.equal(store.jobs.length, 0); });
test('prices come from the data file only', () => { for (const q of ['how much is a new furnace', 'what do you charge to unclog a drain', 'price for a toilet install']) assert.match(start().say(q), /won't guess\. A person will tell you/, q); assert.match(start().say('how much is a visit'), /89 dollars/); assert.match(start().say('how much is a visit tonight'), /159 dollars/); });
test('possible danger, then silence, alerts a person', () => { const { store, agent, say } = start(); assert.match(say('I smelled gas yesterday'), /right now/); agent.silence(); agent.silence(); assert.equal(store.alerts[0].kind, 'gas'); });
test('hang up half way leaves a note, marked not confirmed', () => { const { store, agent } = start(); for (const l of BOOK) agent.hear(l); agent.hangup(); assert.equal(store.messages[0].confirmedByCaller, false); });
test('the scorer catches wrong facts', () => { const f = (agent) => wrongFacts([{ agent, tools: [] }], createStore()); assert.match(f('It is 99 dollars.')[0], /price/); assert.match(f('Come 9 to 11 AM.')[0], /no tool/); assert.match(f("You're booked.")[0], /did not happen/); assert.match(f('On Monday, January 12.')[0], /weekday/); });
test('tools refuse bad input', () => { const t = createTools({ now: () => new Date(DAY) }); const ok = { issue: 'drain', date: '2027-01-13', time: t.call('check_diary', { date: '2027-01-13' }).times[0], place: '1 A Street', name: 'A B', phone: '2025550106', confirmed: true }; assert.equal(t.call('book_job', { ...ok, confirmed: 'yes' }).error, 'not_confirmed_by_caller'); assert.equal(t.call('book_job', { ...ok, phone: '12' }).error, 'bad_phone'); assert.equal(t.call('book_job', { ...ok, time: '09:00' }).error, 'slot_not_free'); assert.equal(t.call('book_job', ok).ok, true); assert.equal(t.call('book_job', ok).error, 'slot_not_free'); assert.equal(t.call('constructor').error, 'unknown_tool'); });
test('odd input never throws', () => { for (const j of ['', '???', 'a'.repeat(5000), '<script>alert(1)</script>', '1 2 3 4 5 6 7 8 9 0 1 2 3']) { const { agent } = start(); for (let i = 0; i < 5; i++) agent.hear(j); } });
test('every issue id is unique', () => assert.equal(new Set(ISSUES.map((i) => i.id)).size, ISSUES.length));
test('no blocked words, long dashes or leftovers in docs', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => { const u = new URL(f.name + (f.isDirectory() ? '/' : ''), d); return f.isDirectory() ? walk(u) : [u]; });
  const files = [...walk(new URL('../docs/', import.meta.url)), new URL('../README.md', import.meta.url)].filter((u) => /\.(html|css|js|json|md|txt)$/.test(u.pathname));
  const bad = new RegExp(['whats' + 'app', 'tele' + 'gram', 'sky' + 'pe', 'dis' + 'cord', 'mail' + 'to:', '\u2013', '\u2014', 'twi' + 'lio', 'va' + 'pi', 'ret' + 'ell', 'tallow', 'zafar', 'mehmood'].join('|'), 'i');
  for (const u of files) { const m = bad.exec(fs.readFileSync(u, 'utf8')); assert.equal(m?.[0], undefined, u.pathname); }
});
