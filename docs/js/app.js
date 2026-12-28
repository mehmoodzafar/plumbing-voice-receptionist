import { createAgent } from './core/agent.js';
import { createStore, createTools } from './core/tools.js';
import { ISSUES, SAFETY } from './core/data.js';
import { sayDay, sayWindow } from './core/time.js';
import { SAMPLES } from './calls/calls.js';
import { playCall, sampleLines } from './calls/score.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clockOf = (iso) => { const d = new Date(iso); const h = d.getUTCHours(); return `${h % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const mmss = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const keep = (t) => t.replace(/\b([\dJM]) (?=\d\b)/g, '$1\u00a0'); // do not break "2 0 2" over two lines

// ---------- job ticket, drawn from the engine's own state ----------
const phoneMask = (d) => { const f = d.padEnd(10, '_'); return `${f.slice(0, 3)} ${f.slice(3, 6)} ${f.slice(6)}`; };
const TICKET = { job: ['Job', 'Priority', 'Address', 'Name', 'Phone', 'Arrival'], emergency: ['Danger', 'Priority', 'Address', 'Phone'], message: ['Message', 'Name', 'Phone'] };
class Ticket {
  constructor(root) { this.root = root; this.clear(); }

  clear() { this.last = {}; this.saved = null; this.events = []; this.draw({ intent: null, slots: {} }, []); }

  // steps: every engine step so far
  show(steps) { this.saved = null; this.events = []; let v = { intent: null, slots: {} }; for (const s of steps) { v = this.take(s, v); } this.draw(v, steps); }

  take(step) {
    const v = structuredClone(step.view);
    for (const { name, args, result: r } of step.tools) {
      if (!r.ok) { if (name === 'lookup_fact') this.events.push('Price or fact not on file'); continue; }
      if (name === 'alert_on_call') this.events.push(args.update ? 'Details sent to Luis' : 'Luis alerted (simulated)');
      if (name === 'check_diary') this.events.push(args.date ? `Diary checked for ${sayDay(args.date)}` : 'Diary checked');
      if (name === 'check_on_call') this.events.push('On-call slots checked');
      if (name === 'lookup_fact') this.events.push('Answer read from the data file');
      if (name === 'transfer_call') { this.events.push(`Put through to ${r.to === 'office' ? 'the office' : 'Luis, on call'} (simulated)`); this.moved = true; }
      if (name === 'book_job') { this.saved = { kind: 'job', r }; this.events.push(`Saved ${r.id} after the caller said yes`); }
      if (name === 'take_message') { this.saved = { kind: 'message', r }; this.events.push(`Saved ${r.id}`); }
    }
    v.moved = step.outcome === 'human_transfer'; v.passed = step.outcome === 'emergency_transfer';
    return v;
  }

  draw(v, steps) {
    const kind = this.saved?.kind ?? (v.intent in TICKET ? v.intent : 'job');
    const x = v.slots ?? {}; const r = this.saved?.r; const val = {};
    const label = (id) => { const l = ISSUES.find((i) => i.id === id)?.label ?? 'Other job'; return l[0].toUpperCase() + l.slice(1); };
    if (kind === 'emergency') { const l = SAFETY[v.emergency].label; val.Danger = l[0].toUpperCase() + l.slice(1); val.Priority = 'Emergency'; }
    else if (r?.job) { val.Job = label(r.issue); val.Priority = r.urgent ? 'Urgent, on call' : 'Normal visit'; } else if (x.issue) { val.Job = label(x.issue); if (v.urgent) val.Priority = 'Urgent, on call'; else if (x.date) val.Priority = 'Normal visit'; }
    val.Address = r?.place ?? x.place?.label; val.Name = r?.name ?? x.name; val.Message = r?.message ?? x.message;
    const phone = r?.phone ?? x.phone ?? v.partialPhone; if (phone) val.Phone = phoneMask(phone);
    const date = r?.date ?? x.date; const time = r?.time ?? x.time;
    if (date && time) val.Arrival = `${sayDay(date)}, ${sayWindow(time, r?.urgent ?? v.urgent).replaceAll(' ', '\u00a0')}`;
    const stamp = r ? [`Saved ${r.id}`, 'done'] : v.passed || v.moved ? ['Put through', 'done'] : v.urgent || v.emergency ? ['Luis alerted', 'alert'] : val.Job || val.Message ? ['Not saved yet', 'wait'] : ['Blank', ''];
    this.root.replaceChildren(
      el('header', {}, el('div', {}, el('h2', { textContent: kind === 'message' ? 'Message' : kind === 'emergency' ? 'Emergency' : 'Job ticket' }), el('p', { textContent: 'Pipwell Plumbing & Air' })), el('span', { className: `stamp ${stamp[1]}`, textContent: stamp[0] })),
      el('dl', {}, ...TICKET[kind].map((k) => { const t = val[k] ?? ''; const cls = [t && t !== this.last[k] ? 'new' : '', /Urgent|Emergency/.test(t) ? 'hot' : ''].join(' ').trim(); return el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: t, className: cls })); })),
      el('ol', {}, ...(this.events.length ? this.events.slice(-4).map((t) => el('li', { textContent: t })) : [el('li', { textContent: steps.length ? 'Nothing is saved until the caller says yes.' : 'Fills in as the caller talks.' })])));
    this.last = val;
  }
}
function turnNode(who, text, safety = false) { return el('div', { className: `turn ${who}${safety ? ' safety' : ''}` }, el('b', { textContent: who === 'agent' ? 'Receptionist' : 'Caller' }), el('p', { textContent: keep(text) })); }
function follow(box, node) { const gap = node.offsetTop + node.offsetHeight - box.offsetTop - box.clientHeight + 22; if (gap > box.scrollTop) box.scrollTo({ top: gap, behavior: calm ? 'auto' : 'smooth' }); }

// ---------- recorded calls ----------
class Player {
  constructor(audio) { this.audioMap = audio; this.ticket = new Ticket($('ticket')); this.sound = new Audio(); this.sound.preload = 'auto'; this.token = 0; this.state = 'idle'; }

  load(call) {
    this.halt(); this.call = call; this.steps = playCall(call).steps;
    const rec = this.audioMap?.[call.id];
    this.lines = sampleLines(call).map((l, i) => {
      const a = rec?.[i]?.text === l.text ? rec[i] : null; // never play a voice that does not match the words
      return { ...l, file: a?.file ?? null, ms: a?.ms ?? 500 + l.text.length * 45 };
    });
    this.voiced = this.lines.every((l) => l.file);
    let t = 0; for (const l of this.lines) { l.at = t; t += l.ms; } this.total = t;
    $('call').dataset.time = clockOf(call.now).endsWith('PM') ? 'night' : 'day'; $('clock').textContent = clockOf(call.now);
    for (const b of $('picks').children) b.setAttribute('aria-pressed', b.dataset.id === call.id);
    $('play').querySelector('span').textContent = { 'night-burst': 'Play a night call', 'tune-up': 'Play a booking call', person: 'Play a call for a person' }[call.id];
    $('voicenote').textContent = this.voiced ? 'Both voices in the recordings are computer made (Kokoro, a free voice model). The caller is scripted. The words of the receptionist are what the call rules really answer.' : 'The voice files did not load, so the call plays as text.';
    this.clear(); this.drawPipe(); this.controls();
  }

  clear() { $('log').replaceChildren(); this.ticket.clear(); this.nodes = []; this.tick(0); }

  halt() { this.token++; this.sound.pause(); this.state = 'idle'; }

  controls() {
    const live = ['playing', 'paused', 'preview'].includes(this.state);
    $('pause').disabled = $('stop').disabled = !live; $('pause').textContent = this.state === 'paused' ? 'Resume' : 'Pause';
  }

  say(text) { if ($('status').textContent !== text) $('status').textContent = text; }

  open(i) { // line i starts: draw it, and update the ticket when the agent has understood
    const l = this.lines[i]; const n = turnNode(l.who, l.text);
    for (const o of this.nodes) o.classList.remove('now');
    n.classList.add('now'); this.nodes.push(n); $('log').append(n); follow($('log'), n);
    if (l.who === 'agent') this.ticket.show(this.steps.slice(0, l.step + 1));
    if (this.state !== 'preview') this.say(l.who === 'agent' ? 'Receptionist is talking' : 'Caller is talking');
  }

  words(i, f) {
    const p = this.nodes[i]?.querySelector('p'); if (!p) return; const t = keep(this.lines[i].text);
    let cut = f >= 1 ? t.length : Math.floor(t.length * f); while (cut > 0 && cut < t.length && t[cut] !== ' ') cut++;
    if (p.dataset.cut === String(cut)) return; p.dataset.cut = cut;
    p.replaceChildren(t.slice(0, cut), el('span', { className: 'unsaid', textContent: t.slice(cut) }));
  }

  async run({ silent = false } = {}) {
    this.halt(); this.clear(); const my = this.token; this.state = silent ? 'preview' : 'playing'; this.controls();
    if (silent) this.say('Silent preview');
    for (let i = 0; i < this.lines.length; i++) {
      this.at = i; this.open(i);
      const l = this.lines[i]; const ok = await (silent || !l.file ? this.timed(i, my, silent ? 0.55 : 1) : this.spoken(i, my));
      if (!ok) return; this.words(i, 1); this.tick(l.at + l.ms);
    }
    for (const o of this.nodes) o.classList.remove('now');
    this.state = 'idle'; this.controls(); this.say(silent ? 'That was the silent preview' : 'Call ended');
    const n = el('p', { className: 'over', textContent: { job_booked: 'The job is booked and the caller has a job number.', human_transfer: 'The caller is with a person (simulated).' }[this.steps.at(-1).outcome] }); $('log').append(n); follow($('log'), n);
  }

  timed(i, my, speed) { // no sound: walk through the words at reading speed
    const l = this.lines[i]; const ms = l.ms * speed; let done = 0; let t = performance.now();
    return new Promise((res) => { const step = () => { if (my !== this.token) return res(false); const n = performance.now(); if (this.state !== 'paused') done += n - t; t = n; const f = Math.min(1, done / ms); this.words(i, f); this.tick(l.at + l.ms * f); if (f >= 1) return res(true); setTimeout(step, 50); }; step(); });
  }

  spoken(i, my) {
    const l = this.lines[i]; const s = this.sound; s.src = `audio/${l.file}`;
    if (this.lines[i + 1]?.file) { this.ahead = new Audio(`audio/${this.lines[i + 1].file}`); this.ahead.preload = 'auto'; }
    return new Promise((res) => {
      let over = false; const end = (v) => { if (over) return; over = true; clearInterval(poll); s.onended = s.onerror = null; res(v); };
      const poll = setInterval(() => { if (my !== this.token) return end(false); const f = Math.min(1, s.currentTime * 1000 / l.ms); this.words(i, f); this.tick(l.at + l.ms * f); }, 60);
      s.onended = () => end(my === this.token);
      const fallback = () => { if (my !== this.token) return end(false); if (over) return; over = true; clearInterval(poll); this.timed(i, my, 1).then(res); };
      s.onerror = fallback; if (this.state !== 'paused') s.play().catch((e) => { if (e.name !== 'AbortError') fallback(); });
    });
  }

  pause() {
    if (this.state === 'preview') { this.halt(); this.state = 'idle'; this.controls(); this.say('Preview stopped'); return; }
    if (this.state === 'playing') { this.state = 'paused'; this.sound.pause(); this.say('Paused'); } else if (this.state === 'paused') { this.state = 'playing'; if (this.lines[this.at].file) this.sound.play(); this.say(this.lines[this.at].who === 'agent' ? 'Receptionist is talking' : 'Caller is talking'); }
    this.controls();
  }

  stop() { this.halt(); this.clear(); this.controls(); this.say('Ready'); }

  // The timeline is two pipes: hot for the caller, cold for the receptionist.
  drawPipe() {
    const w = $('pipe').clientWidth || 300; const y = { caller: 10, agent: 38 }; const px = (ms) => 4 + ms / this.total * (w - 8); const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg'); const bed = []; this.pipes = [];
    this.lines.forEach((l, i) => { const prev = this.lines[i - 1]; const d = `M${px(l.at)} ${prev ? y[prev.who] : y[l.who]}${prev ? `V${y[l.who]}` : ''}H${px(l.at + l.ms)}`; bed.push(d); this.pipes.push({ l, d }); });
    const add = (d, c, len) => { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); p.setAttribute('class', c); if (len) { p.setAttribute('pathLength', 1); p.style.strokeDasharray = '1 2'; p.style.strokeDashoffset = 1; p.style.visibility = 'hidden'; } svg.append(p); return p; };
    bed.forEach((d) => add(d, 'bed')); for (const p of this.pipes) p.node = add(p.d, p.l.who, true);
    $('pipe').replaceChildren(svg); this.tick(this.now ?? 0);
  }

  tick(ms) { this.now = ms; $('time').textContent = `${mmss(ms)} of ${mmss(this.total)}`; for (const p of this.pipes ?? []) { const f = Math.max(0, Math.min(1, (ms - p.l.at) / p.l.ms)); p.node.style.visibility = f > 0 ? '' : 'hidden'; p.node.style.strokeDashoffset = 1 - f; } }
}

// ---------- typed call ----------
const CHIPS = ['I smell gas in the basement', 'My kitchen drain is clogged', 'How much to come out and look?', 'The furnace died and it is freezing', 'Let me talk to a person'];
const live = { when: 'night', agent: null, steps: [], ticket: new Ticket($('ticket2')) };
function liveNow() { const d = new Date(); const day = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), live.when === 'night' ? 21 : 10, live.when === 'night' ? 40 : 15)); while (live.when === 'day' && [0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1); return day; }
function liveShow(step) {
  live.steps.push(step);
  const parts = []; for (const s of step.say) { if (parts.length && parts.at(-1).i && s.interruptible) parts.at(-1).t += ` ${s.text}`; else parts.push({ t: s.text, i: s.interruptible }); }
  for (const p of parts) $('log2').append(turnNode('agent', p.t, !p.i));
  live.ticket.show(live.steps);
  if (step.ended) { $('status2').textContent = 'Call ended'; $('log2').append(el('p', { className: 'over', textContent: 'Press "Start over" for a new call.' })); } else $('status2').textContent = 'Your turn';
  follow($('log2'), $('log2').lastElementChild);
}
function liveStart() {
  live.steps = []; const t = liveNow(); $('log2').replaceChildren(); $('live').dataset.time = live.when; $('clock2').textContent = clockOf(t.toISOString());
  live.ticket.clear(); live.agent = createAgent({ now: () => t, tools: createTools({ store: createStore(), now: () => t }) }); liveShow(live.agent.start());
}
function liveSay(text) { if (!text.trim()) return; if (live.steps.at(-1).ended) liveStart(); $('log2').append(turnNode('caller', text.trim())); liveShow(live.agent.hear(text)); }
$('form').onsubmit = (e) => { e.preventDefault(); const v = $('words').value; $('words').value = ''; liveSay(v); };
$('again').onclick = () => { liveStart(); $('words').focus({ preventScroll: true }); };
for (const b of document.querySelectorAll('[data-when]')) b.onclick = () => { live.when = b.dataset.when; for (const o of document.querySelectorAll('[data-when]')) o.setAttribute('aria-pressed', o === b); liveStart(); };
$('chips').append(...CHIPS.map((t) => { const b = el('button', { type: 'button', textContent: t }); b.onclick = () => { liveStart(); liveSay(t); if (innerWidth < 760) $('live').scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' }); }; return b; }));
liveStart();

// ---------- start ----------
const audio = await fetch('audio/audio.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
const player = new Player(audio);
$('picks').append(...SAMPLES.map((c) => { const b = el('button', { type: 'button' }, el('span', { textContent: c.title.split(',')[0] }), el('span', { textContent: clockOf(c.now) })); b.dataset.id = c.id; b.onclick = () => { player.load(c); start(); }; return b; }));
function start() { player.run(); if (innerWidth < 760) $('call').scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' }); }
$('play').onclick = start; $('pause').onclick = () => player.pause(); $('stop').onclick = () => player.stop();
player.load(SAMPLES[0]);
player.warm = player.lines.slice(0, 2).filter((l) => l.file).map((l) => Object.assign(new Audio(`audio/${l.file}`), { preload: 'auto' })); // the first press answers at once
if (calm) player.say('Ready'); else player.run({ silent: true });
new ResizeObserver(() => player.drawPipe()).observe($('pipe'));
fetch('tests.json').then((r) => r.json()).then((t) => { $('tests').textContent = `${t.new.calls} new calls were written after the rules were finished and run once: ${t.first.passed} of ${t.first.calls} worked the first time. The failures were fixed, and now all ${t.new.passed} pass, along with the ${t.main.passed} calls used while building.`; }).catch(() => { $('tests').textContent = 'The test numbers did not load.'; });
window.__demo = { player, live };
