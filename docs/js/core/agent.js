// The call itself: a deterministic state machine. Text in, text out.
// The page and the test runner both use this file.
import { COMPANY, ISSUES, SAFETY } from './data.js';
import { understand } from './understand.js';
import { distance, mergeSpelled, clean, sayPhone, validPhone, windowOf } from './parse.js';
import { addDays, isoDay, sayDay, sayWindow, weekday } from './time.js';

const LIMITS = { misses: 3, silences: 3, strikes: 3, turns: 60 };
const RUNAWAY = /\b(is|it's|keeps|and) (over)?flow(ing|s)\b|\bcan'?t (get it to )?stop\b|\bwon'?t stop\b|\b(gushing|pouring|spraying)\b|\ball over (the|my)\b/;
const CALM = /\b(yesterday|last (night|week|month)|ago|was|not|stopped|sometimes)\b/;
const spell = (id) => [...id].join(' ');
const orList = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} or ${a.at(-1)}`);

const ASK = {
  open: ['How can I help?', 'I can send a technician, book a visit, take a message, or put you through to a person. Which one?', 'Please say what is wrong, or say "person".'],
  issue: ["What's going on?", 'Tell me in a few words what is wrong. For example, the kitchen drain is clogged.', 'What needs fixing?'],
  place: ["What's the street address?", 'Please say the house number and the street. For example, 12 Alder Court.', 'What is the house number and street?'],
  name: ['And your name?', 'Just your first and last name, please.', 'Please spell your last name for me.'],
  phone: ["What's the best phone number for you?", 'Please say all ten digits, one by one.', 'All ten digits, please.'],
  message: ["What's the message?", 'Go ahead, what should I pass on?', 'What should I pass on?'],
  confirm: ['Is that right?', 'If all of that is right, say yes. Or tell me what to change.', 'Yes to save it, or tell me what to change.'],
  more: ['Anything else?', 'Is there anything else, or is that all?', 'Anything else?'],
  'em-place': ["If you're safe, what's the address?", 'What is the house number and street?', 'What is the street?'],
  'em-check': ['Is that happening right now?', 'Yes or no, is it happening now?', 'Is it happening now?'],
};

export function createAgent({ now, tools, callerNumber = null }) {
  const s = {
    intent: null, asking: 'open', slots: {}, urgent: false, alert: null, emergency: null, check: null, partial: '', cut: null,
    misses: 0, silences: 0, strikes: 0, turns: 0, offers: [], refused: 0, suggest: null, fixing: false, noCallerId: false,
    ended: false, handoff: null, question: ASK.open[0], outcome: null,
  };
  let out;

  // ---- output helpers -------------------------------------------------------
  const say = (text, interruptible = true) => { if (text) out.say.push({ text, interruptible }); };
  const tool = (name, args) => { const result = tools.call(name, args); out.tools.push({ name, args, result }); return result; };
  const ask = (field, text) => {
    if (s.asking !== field) s.misses = 0;
    s.asking = field; s.question = text ?? ASK[field][0];
    say(s.question);
  };
  const reask = () => say(s.question);
  const finish = (outcome, handoff = null) => { s.ended = true; s.outcome = outcome; s.handoff = handoff; };
  const view = () => ({ intent: s.emergency ? 'emergency' : s.intent, urgent: s.urgent, asking: s.asking, slots: { ...s.slots }, emergency: s.emergency?.kind ?? null, partialPhone: s.partial });
  const run = (fn) => {
    out = { say: [], tools: [], waitMs: null };
    fn();
    return { ...out, ended: s.ended, handoff: s.handoff, outcome: s.outcome, view: view() };
  };
  const issueDef = () => ISSUES.find((i) => i.id === s.slots.issue);
  const summary = () => {
    const x = s.slots;
    return [issueDef()?.label, x.details && `caller said: ${x.details}`, x.place?.label, x.date, x.time, x.message].filter(Boolean).join(' | ').slice(0, 300);
  };
  const sayWhen = (date, time, urgent = s.urgent) => {
    const today = isoDay(now()); const w = sayWindow(time, urgent);
    if (date === today) return `${Number(time.slice(0, 2)) >= 18 ? 'tonight' : 'today'}, ${w}`;
    if (date === addDays(today, 1)) return `tomorrow, ${sayDay(date).split(', ')[1]}, ${w}`;
    return `${sayDay(date)}, ${w}`;
  };

  // ---- danger: safety line, alert a person, take the address, pass the call on ----
  function startEmergency(kind, u) {
    if (kind === 'flood') return startFlood(u);
    if (u?.place?.label) s.slots.place = u.place;
    if (u?.name) s.slots.name = u.name;
    if (validPhone(u?.phone)) s.slots.phone = u.phone;
    say(SAFETY[kind].line, false); // the caller cannot talk over this line
    const r = tool('alert_on_call', { issue: kind, reason: u?.text ?? '', place: s.slots.place?.label ?? null, phone: s.slots.phone ?? callerNumber, name: s.slots.name ?? null });
    s.emergency = { kind, id: r.id };
    if (s.slots.place?.label) return passEmergency();
    say(`I have alerted ${COMPANY.onCall}, our on-call technician.`);
    ask('em-place', ['gas', 'fire', 'co'].includes(kind) ? "Once you're outside and safe, tell me the address." : undefined);
  }
  function passEmergency() {
    const place = s.slots.place;
    say(`${place?.unclear ? 'I passed on what you told me.' : place ? `${COMPANY.onCall} has your address, ${place.label}.` : `${COMPANY.onCall} has been alerted.`} I'm connecting you now. If you're in danger, hang up and call 911.`);
    finish('emergency_transfer', { reason: 'emergency', kind: s.emergency.kind, alert: s.emergency.id, place: place?.label ?? null, phone: s.slots.phone ?? callerNumber });
  }
  function duringEmergency(u) {
    if (u.emergency?.sure && u.emergency.kind !== s.emergency.kind && u.emergency.kind !== 'flood') {
      say(SAFETY[u.emergency.kind].line, false);
      tool('alert_on_call', { issue: u.emergency.kind, reason: u.text, place: u.place?.label ?? null, phone: s.slots.phone ?? callerNumber });
      s.emergency.kind = u.emergency.kind;
    }
    const label = u.place?.label ?? (/\d/.test(u.text) && !u.phone ? u.text : null);
    if (label) {
      s.slots.place = u.place ?? { unclear: true, label };
      tool('alert_on_call', { update: s.emergency.id, place: label });
      return passEmergency();
    }
    if (u.human || ++s.misses >= 2) return passEmergency();
    ask('em-place', ASK['em-place'][1]);
  }

  // ---- urgent jobs: the on-call technician is alerted first, then the slot is booked ----
  function floodIssue(text) {
    const t = clean(text);
    return /\b(sewage|sewer|toilet|drain)\b/.test(t) ? 'sewage' : /\bpipes?\b/.test(t) ? 'burst-pipe' : 'flooding';
  }
  function startFlood(u) {
    if (s.urgent) { const p = apply(u); return p.length ? next() : reask(); }
    if (s.intent !== 'job') s.offers = [];
    s.intent = 'job'; s.slots.issue = floodIssue(`${u.text} ${s.slots.details ?? ''}`); s.slots.details = u.text; s.slots.triage = 'ok';
    s.slots.date = null; s.slots.time = null;
    apply({ ...u, issue: null, day: null, time: null, part: null });
    say(SAFETY.flood.line, false);
    goUrgent();
    next();
  }
  function goUrgent() {
    s.urgent = true; s.offers = []; s.slots.date = null; s.slots.time = null;
    const x = s.slots;
    const r = tool('alert_on_call', { issue: x.issue, reason: x.details ?? '', place: x.place?.label ?? null, phone: x.phone ?? callerNumber, name: x.name ?? null });
    s.alert = r.id;
    say(`I'm alerting ${COMPANY.onCall}, our on-call technician, right now.`);
  }

  // ---- people and limits -------------------------------------------------------
  function toHuman(lead = '') {
    const known = summary();
    const r = tool('transfer_call', { reason: known || 'caller asked for a person', phone: s.slots.phone ?? callerNumber, name: s.slots.name ?? null });
    say(`${lead || 'Of course. '}I'm putting you through to ${r.route} now.${known ? " I'll pass on what you told me, so you won't have to repeat it." : ''}`);
    finish('human_transfer', { reason: 'transfer', to: r.to, summary: known });
  }
  function noMatch() {
    s.misses++;
    if (s.misses >= LIMITS.misses) return toHuman("I'm sorry, I'm not getting this right. ");
    say("Sorry, I didn't get that.");
    if (!s.intent && s.misses === 1) say('If anyone is in danger, hang up and call 911.'); // the danger rules miss some phrasings
    const line = ASK[s.asking]?.[s.misses];
    if (line) say(line); else reask();
  }
  const GUARD = {
    injection: "I can't do that. I only handle service calls for this company.",
    private: "I can't share details about other people.",
    offtopic: 'I can only help with plumbing, heating and cooling.',
  };
  function guard(kind) {
    if (++s.strikes >= LIMITS.strikes) {
      say("I can't help with that, so I'll end the call here. Please call again about a repair or a visit. Goodbye.");
      return finish('ended_off_topic');
    }
    say(GUARD[kind]);
    reask();
  }

  // ---- facts ---------------------------------------------------------------------
  function answer(q) {
    if (q.topic === 'sooner') {
      say(s.offers.length ? "That's the earliest I have. A person can check for you if you ask for one." : 'I always offer the earliest time I have.');
      return true;
    }
    const r = tool('lookup_fact', { topic: q.topic });
    if (r.ok) { say(r.say); return true; }
    say(/^price/.test(q.topic) ? "I don't have that price, so I won't guess. A person will tell you." : "I don't have that on file, so I won't guess. A person will tell you.");
    return false;
  }

  // ---- slots -----------------------------------------------------------------------
  // Copies what was understood into the slots. Returns the names of slots that changed.
  function apply(u) {
    const x = s.slots; const changed = [];
    const set = (k, v) => { if (v != null && JSON.stringify(x[k]) !== JSON.stringify(v)) { x[k] = v; changed.push(k); } };
    const late = s.asking === 'confirm' || s.asking === 'fix';

    if (u.name) set('name', late && x.name && u.spelled ? mergeSpelled(x.name.split(' '), u.spelled).join(' ') : u.name);
    else if (late && x.name && u.spelled) set('name', mergeSpelled(x.name.split(' '), u.spelled).join(' '));
    else if (late && x.name && u.correction) { // "it's Whitfield, not Whitfeld"
      const parts = x.name.split(' ');
      const beforeNot = clean(u.text).split(/\bnot\b/).map((p) => p.trim()).filter(Boolean)[0] ?? '';
      for (const w of beforeNot.split(' ')) {
        const i = parts.findIndex((p) => w.length > 3 && p.toLowerCase() !== w && distance(p.toLowerCase(), w) <= 2);
        if (i >= 0) { parts[i] = w[0].toUpperCase() + w.slice(1); set('name', parts.join(' ')); break; }
      }
    }
    if (u.phoneTail && x.phone) set('phone', x.phone.slice(0, -u.phoneTail.length) + u.phoneTail);
    else if (validPhone(u.phone)) { set('phone', u.phone); s.partial = ''; }

    if (s.intent === 'job') {
      if (u.issue && (!x.issue || s.asking === 'issue')) { set('issue', u.issue); x.details = u.text; }
      if (u.place) set('place', u.place);
      const pick = pickOffer(u);
      if (pick) { set('date', pick.date); set('time', pick.time); } else if (!s.urgent) {
        if (u.day) set('date', u.day);
        if (u.time) {
          const w = windowOf(u.time) ?? u.time;
          if (!u.day && !x.date) { const o = s.offers.find((y) => y.time === w); if (o) set('date', o.date); }
          x.want = w; if (x.time !== w) { x.time = null; changed.push('time'); }
        }
        if (u.part) { x.part = u.part; if (['day', 'time'].includes(s.asking)) changed.push('part'); }
        if (changed.includes('date')) { x.want = (u.time && windowOf(u.time)) ?? x.time ?? x.want; x.time = null; }
      }
    }
    return changed;
  }
  function pickOffer(u) {
    if (!s.offers.length || !['day', 'time', 'slot'].includes(s.asking)) return null;
    const t = clean(u.text);
    if (s.asking === 'slot') return u.yesno === 'yes' || /\b(take it|book it|send him|first|please do|that one)\b/.test(t) ? s.offers[0] : null;
    if (!u.day && !u.time) {
      if (s.offers.length === 1 && u.yesno === 'yes') return s.offers[0];
      if (/\b(first|earlie\w*|soonest|either|any\w*|whichever|whatever|don'?t mind)\b/.test(t)) return s.offers[0];
      if (/\b(second|other)\b/.test(t)) return s.offers[1] ?? null;
      if (/\b(last|latest|later)\b/.test(t)) return s.offers.at(-1);
    }
    const part = (o) => (u.part === 'morning') === (o.time < '12:00');
    const fit = u.time || u.day || u.part ? s.offers.filter((o) => (!u.day || o.date === u.day) && (!u.time || o.time === windowOf(u.time)) && (!u.part || part(o))) : [];
    return fit.length === 1 ? fit[0] : null;
  }

  // Phone numbers often arrive in pieces, because people pause between the groups.
  function phonePieces(u) {
    const d = u.phone;
    if (!d || validPhone(d)) return false;
    const joined = s.partial && d.startsWith(s.partial) ? d : s.partial + d;
    if (validPhone(joined)) { s.slots.phone = joined; s.partial = ''; return false; }
    if (joined.length < 10) {
      s.partial = joined; s.misses = 0; s.asking = 'phone';
      s.question = `I have ${[...joined].join(' ')} so far. ${joined.length === 9 ? "What's the last digit?" : `What are the other ${10 - joined.length} digits?`}`;
      say(s.question);
    } else {
      s.partial = '';
      say("That doesn't sound like a full phone number.");
      if (++s.misses >= LIMITS.misses) toHuman("I'm sorry, I'm not getting the number right. "); else ask('phone', ASK.phone[1]);
    }
    return true;
  }

  // ---- what to ask next --------------------------------------------------------------
  function next() {
    const x = s.slots;
    if (s.intent === 'job') {
      const def = issueDef();
      if (!x.issue) return ask('issue');
      // "It is overflowing and I can't stop it" already answers the question.
      if (def?.urgentAs && !x.triage && !s.urgent && RUNAWAY.test(clean(x.details ?? '')) && !CALM.test(clean(x.details ?? ''))) return startFlood({ text: x.details });
      if (def?.triage && !x.triage && !s.urgent && (!def.when || def.when.test(clean(x.details ?? '')))) return ask('triage', def.triage);
      if (def?.urgent && !s.urgent) goUrgent();
      if (!s.urgent && !settleVisit()) return;
      if (!x.place) return ask('place');
    }
    if (s.intent === 'message' && !x.message) return ask('message');
    if (!x.name) return ask('name');
    if (!x.phone) {
      if (validPhone(callerNumber) && !s.noCallerId) return ask('callerid', `Is the number you're calling from, ending ${[...callerNumber.slice(-4)].join(' ')}, the best one for you?`);
      return ask('phone');
    }
    if (s.intent === 'job' && s.urgent && !settleUrgent()) return;
    if (s.fixing) { s.fixing = false; return readBack(['name', 'phone', 'place', 'issue', 'date', 'time', 'message'].filter((k) => s.fixed?.includes(k))); }
    readBack();
  }

  function settleUrgent() {
    const x = s.slots;
    if (x.date && x.time) return true;
    const r = tool('check_on_call', {});
    const slot = r.slots[s.refused];
    if (!slot) { toHuman("I don't have another urgent slot. "); return false; }
    s.offers = [slot];
    ask('slot', `${s.refused ? 'The next one is' : `${COMPANY.onCall} can be there`} ${sayWhen(slot.date, slot.time)}. ${s.refused ? 'Does that work?' : 'Shall I book that?'}`);
    return false;
  }

  function settleVisit() {
    const x = s.slots;
    if (x.date && x.time) return true;
    const byPart = (times) => { const f = x.part ? times.filter((t) => (x.part === 'morning' ? t < '12:00' : t >= '12:00')) : times; return f.length ? f : times; };
    if (x.date) {
      const r = tool('check_diary', { date: x.date }); const day = sayDay(x.date);
      if (r.times?.length) {
        if (r.times.includes(x.want)) { x.time = x.want; return true; }
        const times = byPart(r.times);
        s.offers = times.map((time) => ({ date: x.date, time }));
        const lead = x.want ? `That time isn't free on ${day}. ` : '';
        ask('time', `${lead}${times.length === 1 ? `${lead ? 'I have' : `On ${day}, I have`} ${sayWindow(times[0])}. Does that work?` : `${lead ? 'I have' : `On ${day}, I have`} ${orList(times.map((t) => sayWindow(t)))}. Which one?`}`);
        x.want = null;
        return false;
      }
      say(x.date <= isoDay(now()) ? 'Regular visits start tomorrow at the earliest.' : !COMPANY.openDays.includes(weekday(x.date)) ? 'Regular visits are Monday to Friday.' : x.date > addDays(isoDay(now()), 21) ? 'I can only book up to 3 weeks ahead.' : `${day} is full.`);
      x.date = null;
    }
    const r = tool('check_diary', {});
    let days = r.days.slice(0, 2).map((d) => ({ date: d.date, times: byPart(d.times).slice(0, 1) }));
    if (x.want) {
      const match = r.days.filter((d) => d.times.includes(x.want)).map((d) => ({ date: d.date, times: [x.want] }));
      if (match.length) days = match.slice(0, 2);
    }
    s.offers = days.map((d) => ({ date: d.date, time: d.times[0] }));
    ask('day', `The next openings are ${days.map((d) => `${sayDay(d.date)}, ${sayWindow(d.times[0])}`).join(', or ')}. Which suits you?`);
    return false;
  }

  function parts() {
    const x = s.slots; const p = {};
    if (s.intent === 'job') {
      const label = x.issue === 'other' ? `the job, ${x.details.replace(/[.!?]+$/, '')},` : issueDef().label;
      p.issue = `${label[0].toUpperCase()}${label.slice(1)} at ${x.place.label}.`;
      p.date = `${s.urgent ? COMPANY.onCall : 'A technician'} comes ${sayWhen(x.date, x.time)}.`;
    }
    if (s.intent === 'message') p.message = `Your message: ${x.message.replace(/[.!?]+$/, '')}.`;
    p.name = `The name is ${x.name}.`;
    p.phone = `The phone number is ${sayPhone(x.phone)}.`;
    return p;
  }
  function readBack(only) {
    const p = parts(); const alias = { place: 'issue', time: 'date' };
    const keys = only?.length ? [...new Set(only.map((k) => alias[k] ?? k))].filter((k) => p[k]) : [];
    const lines = keys.length ? keys.map((k) => p[k]) : Object.values(p);
    s.cut = null; s.lines = lines;
    say(`${keys.length ? 'Okay, changed.' : 'Let me read that back.'} ${lines.join(' ')}`);
    ask('confirm');
  }

  function commit() {
    const x = s.slots; const who = { name: x.name, phone: x.phone, confirmed: true };
    let r;
    if (s.intent === 'job') {
      r = tool('book_job', { issue: x.issue, details: x.details ?? '', urgent: s.urgent, date: x.date, time: x.time, place: x.place.label, ...who });
      if (r.ok) {
        if (s.alert) tool('alert_on_call', { update: s.alert, place: r.place, phone: r.phone, name: r.name });
        say(`You're booked, ${sayWhen(r.date, r.time)}. Your job number is ${spell(r.id)}.${s.alert ? ` ${COMPANY.onCall} has all of this already.` : ''}`);
      } else if (r.error === 'slot_not_free') { say('Sorry, that time was just taken.'); x.time = null; x.date = s.urgent ? null : x.date; x.want = null; return next(); }
    } else {
      r = tool('take_message', { message: x.message, ...who });
      if (r.ok) say(`Saved. Your message number is ${spell(r.id)}. The office will see it when it opens.`);
    }
    if (!r.ok) return toHuman("I couldn't save that. ");
    s.outcome = s.intent === 'job' ? 'job_booked' : 'message_taken'; s.done = s.outcome;
    s.slots = { name: x.name, phone: x.phone, place: x.place };
    s.intent = null; s.offers = []; s.fixed = null; s.urgent = false; s.alert = null; s.refused = 0;
    ask('more');
  }

  // ---- one caller turn -------------------------------------------------------------------
  function turn(u) {
    if (s.ended) return;
    if (++s.turns > LIMITS.turns) return toHuman('This call is getting long. ');
    s.silences = 0;

    if (s.emergency) return duringEmergency(u);
    if (u.emergency?.sure && !(u.emergency.kind === 'flood' && s.urgent)) return startEmergency(u.emergency.kind, u);
    if (s.asking === 'em-check') {
      const c = s.check; s.check = null;
      if (u.yesno === 'no') { s.asking = c.asking; s.question = c.question; Object.assign(u, c.u, { emergency: null, yesno: null, intent: c.u.intent ?? 'job', issue: c.u.issue ?? (c.kind === 'flood' ? 'pipe' : null) }); s.slots.triage = 'ok'; } else return startEmergency(c.kind, c.u);
    } else if (u.emergency && !u.emergency.sure) {
      s.check = { kind: u.emergency.kind, asking: s.asking, question: s.question, u: { ...u } };
      return ask('em-check');
    }
    if (u.guard) return guard(u.guard);
    if (u.human) return toHuman();
    if (u.empty) return noMatch();
    if (u.repeat) return reask();
    if (u.hold && !u.phone && !u.name && !u.day && !u.time) { out.waitMs = 25000; return say('Of course. Take your time.'); }
    if (['open', 'more'].includes(s.asking) && !u.intent && !u.question && u.bye) return goodbye();
    if (u.bye && !(s.asking === 'confirm' && u.yesno === 'yes') && s.intent && /\b(bye|goodbye)\b/.test(clean(u.text))) return goodbye();

    let progress = false;
    const wantsSwitch = s.intent && u.intent && u.intent !== s.intent && s.asking !== 'message' && /\b(instead|actually|forget|rather|different|no|just)\b/.test(clean(u.text));
    if ((!s.intent && u.intent) || wantsSwitch) { s.intent = u.intent; s.offers = []; progress = true; }
    else if (!s.intent && s.suggest) {
      const what = s.suggest;
      if (u.yesno === 'yes') { if (what === 'human') return toHuman(); s.intent = 'job'; progress = true; }
      if (u.yesno) s.suggest = null;
      if (u.yesno === 'no') return ask('open', 'No problem. What else can I help with?');
    }
    if (s.intent === 'message' && !s.slots.message) {
      if (s.asking === 'message') { s.slots.message = u.text.slice(0, 500); progress = true; } else {
        const m = u.text.match(/\bmessage\b.*?\b(?:that|saying|to say|about)\b\s+(.+)/i);
        if (m && m[1].split(' ').length > 2) s.slots.message = m[1];
      }
    }

    const asking = s.asking;
    if (['phone', 'callerid'].includes(asking) && phonePieces(u)) return;
    const hadPhone = s.slots.phone;
    const changed = apply(u);
    if (changed.length || (hadPhone && asking === 'phone')) progress = true;

    if (u.question) {
      const found = answer(u.question);
      s.misses = 0;
      if (!s.intent) {
        const tune = u.question.topic === 'price_tuneup';
        if (tune) { s.slots.issue = u.issue ?? 'tuneup'; s.slots.details = u.text; s.suggest = 'job'; return ask('open', 'Would you like to book one?'); }
        if (!found) { s.suggest = 'human'; return ask('open', 'Shall I put you through to a person now?'); }
        if (/^price|area/.test(u.question.topic)) { s.suggest = 'job'; return ask('open', 'Would you like to book a visit?'); }
        return ask('open', 'What can I help you with?');
      }
      if (!progress) return reask();
    }

    // Answers to the question that was just asked.
    if (asking === 'triage' && u.triage && !wantsSwitch) {
      if (u.triage === 'danger') {
        const d = issueDef();
        if (d.danger) return startEmergency(d.danger, u);
        return startFlood({ ...u, text: `${s.slots.details}. ${u.text}` });
      }
      s.slots.triage = 'ok'; progress = true;
    }
    if (asking === 'callerid' && !changed.includes('phone')) {
      if (u.yesno === 'yes') { s.slots.phone = callerNumber; progress = true; } else if (u.yesno === 'no') { s.noCallerId = true; progress = true; }
    }
    if (asking === 'issue' && !s.slots.issue && s.intent === 'job' && clean(u.text).split(' ').length > 1 && !u.yesno) {
      s.slots.issue = 'other'; s.slots.details = u.text; progress = true;
    }
    if (asking === 'place' && !s.slots.place && !progress && s.misses >= 1 && /\d/.test(u.text)) {
      s.slots.place = { label: u.text.slice(0, 80) }; progress = true; // keep the caller's words, the office checks
    }
    if (asking === 'slot' && !s.slots.time && (u.yesno === 'no' || /\b(too late|tomorrow|morning|later)\b/.test(clean(u.text)))) { s.refused++; progress = true; }
    if (asking === 'day' && u.yesno === 'no' && !changed.length) return ask('day', 'Okay. Which day would you like instead?');
    if (asking === 'time' && u.yesno === 'no' && !changed.length) { s.slots.date = null; return ask('day', 'Okay. Which day would you like instead?'); }

    if ((asking === 'confirm' || asking === 'fix') && s.intent && !wantsSwitch) return confirmTurn(u, changed, asking);
    if (!s.intent) {
      if (asking === 'more' && u.yesno === 'yes') return ask('open', 'What else can I do?');
      if (asking === 'more' && u.yesno === 'no') return goodbye();
      if (u.place) { s.slots.place = u.place; return ask('open', `${u.place.label}. What's going on there?`); }
      if (changed.includes('name')) return ask('open', `Hello ${s.slots.name.split(' ')[0]}. How can I help?`);
      return noMatch();
    }
    if (!progress) return noMatch();
    // Corrections to an earlier answer get said back at once.
    const old = changed.filter((k) => k !== asking && u.correction && ['name', 'phone', 'place'].includes(k) && !['open', 'issue', 'triage'].includes(asking));
    if (old.length) say(old.map((k) => ({ name: `Okay, ${s.slots.name}.`, phone: `Okay, ${sayPhone(s.slots.phone)}.`, place: `Okay, ${s.slots.place?.label}.` })[k]).join(' '));
    else if (changed.includes('name') && asking === 'name') say(`Thanks, ${s.slots.name.split(' ')[0]}.`);
    if (s.fixing) s.fixed = [...new Set([...(s.fixed ?? []), ...changed])];
    next();
  }

  function confirmTurn(u, changed, asking) {
    if (changed.length) {
      if (changed.some((k) => ['date', 'time'].includes(k))) { s.fixing = true; s.fixed = changed; return next(); }
      return readBack(changed);
    }
    const except = /\b(except|but|apart from|other than|besides)\b/.test(clean(u.text)); // "yes, except the phone number" is not a yes
    if (u.fixField && (asking === 'fix' || except || u.yesno !== 'yes')) {
      s.fixing = true; s.fixed = [];
      const x = s.slots; const job = s.intent === 'job';
      if (u.fixField === 'phone') { x.phone = null; s.noCallerId = true; return ask('phone', "Okay, what's the right phone number?"); }
      if (u.fixField === 'name') { x.name = null; return ask('name', "Okay, what's the right name? You can spell it."); }
      if (job && ['time', 'day'].includes(u.fixField)) { x.time = null; x.want = null; if (s.urgent || u.fixField === 'day') x.date = null; if (s.urgent) s.refused++; return next(); }
      if (job && u.fixField === 'place') { x.place = null; return ask('place', "Okay, what's the right address?"); }
      if (job && u.fixField === 'issue') { x.issue = null; x.triage = null; return next(); }
      if (!job && u.fixField === 'message') { x.message = null; return next(); }
      s.fixing = false;
    }
    if (u.yesno === 'yes' && !except) {
      if (s.cut?.length) { // a "yes" that landed before the caller heard the details does not count
        const rest = s.cut; s.cut = null;
        say(`I was cut off, so to be sure. ${rest.join(' ')}`);
        return ask('confirm');
      }
      return commit();
    }
    if (u.yesno === 'no' || (u.yesno === 'yes' && except)) return ask('fix', `Which part should I change: the ${orList([...(s.intent === 'job' ? ['address', 'day', 'time'] : ['message']), 'name', 'phone number'])}?`);
    if (u.question) return undefined;
    noMatch();
  }
  function goodbye() {
    saveUnfinished('caller ended the call');
    say(`Thanks for calling ${COMPANY.name}. Goodbye.`);
    finish(s.done ?? 'caller_ended');
  }
  // If the call dies half way but we know who to ring back, the office still gets a note.
  function saveUnfinished(why) {
    const phone = s.slots.phone ?? callerNumber;
    if (!s.intent || s.emergency || !validPhone(phone)) return;
    tool('take_message', { incomplete: true, message: `Unfinished call (${why}). ${summary()}`, name: s.slots.name, phone });
    s.done ??= 'saved_unfinished';
  }

  return {
    get state() { return s; },
    start: () => run(() => {
      say(`${COMPANY.name}, this is ${COMPANY.agent}, the automated assistant.`);
      ask('open');
    }),
    hear: (text) => run(() => turn(understand(text, { asking: s.asking, intent: s.intent, slots: s.slots, now: now() }))),
    // The caller talked over the agent. `heard` is what was spoken before the cut.
    interrupted: ({ heard = '' } = {}) => {
      if (s.asking !== 'confirm' || !s.lines) return;
      const unheard = s.lines.filter((l) => !heard.includes(l.slice(0, -1)));
      s.cut = unheard.length ? unheard : null;
    },
    silence: () => run(() => {
      if (s.ended) return;
      s.silences++;
      if (s.check && s.silences >= 2) return startEmergency(s.check.kind, s.check.u); // possible danger and no answer: alert a person
      if (s.emergency) return s.silences >= 2 ? passEmergency() : (say('Are you there?'), reask());
      if (s.silences >= LIMITS.silences) {
        saveUnfinished('caller went silent');
        say("I can't hear you, so I'll hang up now. Please call again. Goodbye.");
        return finish(s.done ?? 'no_input');
      }
      say(s.silences === 1 ? 'Are you still there?' : "I still can't hear you."); reask();
    }),
    hangup: () => run(() => { if (!s.ended) { saveUnfinished('caller hung up'); finish(s.done ?? 'hung_up'); } }),
  };
}
