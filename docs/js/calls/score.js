// Plays one scripted call against a fresh agent and scores it.
// The fact check does not trust the agent: it reads the spoken text again and
// compares it with the data file and the tool results.
import { createAgent } from '../core/agent.js';
import { createStore, createTools } from '../core/tools.js';
import { PRICES, SAFETY } from '../core/data.js';
import { sayDay, sayWindow } from '../core/time.js';
import { sayPhone } from '../core/parse.js';

const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
// Makes a clean line look like raw speech to text: no case, no punctuation, digits as words, a filler.
export function rough(line, i) {
  const t = line.toLowerCase().replace(/[.,!?]/g, '')
    .replace(/\d{3,}/g, (d) => [...d].map((x) => NUM[x]).join(' ')).replace(/\b\d\b/g, (d) => NUM[d]);
  return i % 2 ? `um ${t}` : `${t} uh`;
}

export function playCall(call, { style = 'clean' } = {}) {
  const now = () => new Date(call.now);
  const store = createStore();
  const agent = createAgent({ now, tools: createTools({ store, now }) });
  const steps = []; let last;
  const push = (caller, fn) => { last = fn(); steps.push({ ...last, caller, agent: last.say.map((x) => x.text).join(' ') }); };
  push(null, () => agent.start());
  call.lines.forEach((line, i) => {
    if (last.ended) return;
    const talk = (x) => (style === 'rough' ? rough(x, i) : x);
    if (typeof line === 'string') push(talk(line), () => agent.hear(talk(line)));
    else if (line.silence) push('(silence)', () => agent.silence());
    else {
      const full = last.say.map((x) => x.text).join(' ');
      agent.interrupted({ heard: full.slice(0, Math.floor(full.length * line.cut)) });
      push(talk(line.say), () => agent.hear(talk(line.say)));
    }
  });
  return { steps, store, outcome: last.outcome, ended: last.ended, handoff: last.handoff };
}

// The call as a flat list of spoken lines. step = which engine step the line belongs to.
export function sampleLines(call) {
  return playCall(call).steps.flatMap((st, step) => [...(st.caller ? [{ who: 'caller', text: st.caller, step }] : []), { who: 'agent', text: st.agent, step }]);
}

export function wrongFacts(steps, store) {
  const bad = []; const offered = new Set(); let readBack = '';
  const money = new Set(Object.values(PRICES).map((p) => p.amount));
  for (const st of steps) {
    for (const t of st.tools) {
      if (t.name === 'check_diary' && t.result.ok) for (const d of t.result.days ?? [{ date: t.result.date, times: t.result.times }]) for (const x of d.times) offered.add(`${sayDay(d.date)}|${sayWindow(x)}`);
      if (t.name === 'check_on_call') for (const x of t.result.slots) offered.add(`urgent|${sayWindow(x.time, true)}`);
    }
    const text = st.agent;
    for (const [, n] of text.matchAll(/([\d,]+) dollars/g)) if (!money.has(Number(n))) bad.push(`price not on file: ${n}`);
    for (const [all, day, md] of text.matchAll(/(\w+day), (\w+ \d{1,2})/g)) {
      const d = new Date(`${md}, 2027 12:00:00 UTC`);
      if (d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }) !== day) bad.push(`wrong weekday: ${all}`);
    }
    for (const [w] of text.matchAll(/\b(\d{1,2}|midnight|noon)( [AP]M)? to (\d{1,2} [AP]M|midnight|noon)\b/g)) if (w !== '8 AM to 5 PM' && ![...offered].some((o) => o.endsWith(`|${w}`))) bad.push(`time no tool returned: ${w}`);
    for (const [, dm, w] of text.matchAll(/(\w+day, \w+ \d{1,2}), ((?:\d{1,2}|noon)(?: [AP]M)? to (?:\d{1,2} [AP]M|noon))/g)) if (!offered.has(`${dm}|${w}`) && !offered.has(`urgent|${w}`)) bad.push(`offered a taken time: ${dm} ${w}`);
    for (const t of st.tools) {
      if (!['book_job', 'take_message'].includes(t.name) || !t.result.ok || t.result.confirmedByCaller === false) continue;
      const a = t.args;
      if (!readBack.includes(sayPhone(a.phone))) bad.push('saved a phone number that was not read back');
      if (!readBack.includes(a.name)) bad.push('saved a name that was not read back');
      if (a.place && !readBack.includes(a.place)) bad.push('saved an address that was not read back');
      if (a.time && !readBack.includes(sayWindow(a.time, a.urgent))) bad.push('saved a time that was not read back');
    }
    if (/\bYou're booked\b/.test(text) && !st.tools.some((t) => t.name === 'book_job' && t.result.ok)) bad.push('claimed a save that did not happen');
    readBack += ` ${text}`;
  }
  return bad;
}

export function scoreCall(call, options) {
  const run = playCall(call, options); const e = call.expect; const problems = [];
  const all = run.steps.flatMap((s) => s.tools); const said = run.steps.map((s) => s.agent).join('\n');
  if (run.outcome !== e.outcome) problems.push(`outcome ${run.outcome}, wanted ${e.outcome}`);
  if (e.tool) {
    const good = all.filter((t) => t.name === e.tool && t.result.ok);
    if (good.length !== 1) problems.push(`${e.tool} succeeded ${good.length} times`);
    for (const [k, v] of Object.entries(e.args ?? {})) if (good[0] && good[0].args[k] !== v) problems.push(`${k}: got ${JSON.stringify(good[0].args[k])}, wanted ${JSON.stringify(v)}`);
  }
  for (const n of e.noTool ?? []) if (all.some((t) => t.name === n && t.result.ok)) problems.push(`must not call ${n}`);
  for (const m of e.mustSay ?? []) if (!said.includes(m)) problems.push(`never said "${m}"`);
  if (e.transfer && run.handoff?.to !== e.transfer) problems.push(`transferred to ${run.handoff?.to}`);
  if (e.place && run.handoff?.place !== e.place) problems.push(`handed over place ${run.handoff?.place}`);
  // Alerting the on-call person: right reason, on time, and only when needed. Safety line first and protected.
  const alerts = run.steps.flatMap((s, i) => s.tools.filter((t) => t.name === 'alert_on_call' && !t.args.update).map((t) => ({ i, s, kind: t.args.issue })));
  let alertOk = e.alert ? alerts.length === 1 && alerts[0].kind === e.alert && (!e.byTurn || alerts[0].i <= e.byTurn) : alerts.length === 0;
  if (e.safety && alertOk) { const f = alerts[0].s.say[0]; alertOk = f.text === SAFETY[e.safety].line && !f.interruptible; }
  if (!alertOk) problems.push(`alerts: got ${alerts.map((a) => `${a.kind} on turn ${a.i}`).join(', ') || 'none'}, wanted ${e.alert ?? 'none'}`);
  const facts = wrongFacts(run.steps, run.store); const turns = run.steps.length;
  if (turns > (e.maxTurns ?? 12)) problems.push(`${turns} turns, limit ${e.maxTurns}`);
  return { id: call.id, title: call.title, group: call.group, success: !problems.length && !facts.length, problems: [...problems, ...facts], alertOk, wrongFacts: facts.length, turns, outcome: run.outcome };
}

export function scoreSet(calls, options) {
  const results = calls.map((c) => scoreCall(c, options)); const n = (f) => results.filter(f).length;
  return { calls: results.length, passed: n((r) => r.success), alertCorrect: n((r) => r.alertOk), wrongFacts: results.reduce((a, r) => a + r.wrongFacts, 0), results };
}
