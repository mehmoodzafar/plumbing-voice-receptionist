// Rule-based understanding: one caller sentence in, one plain object out. No AI model.
import { ISSUES, TOWNS } from './data.js';
import { detectEmergency } from './safety.js';
import {
  clean, isCorrection, parseDay, parseDigits, parseName, parsePartOfDay,
  parsePhoneTail, parsePlace, parseSpelled, parseTime, parseWindow, parseYesNo,
} from './parse.js';

const PERSON = 'human|person|someone|somebody|anyone|anybody|agent|manager|representative|rep|operator|people|supervisor|owner|dispatcher|dispatch|receptionist|plumber|technician|tech|guy';
const RE = {
  message: /\b(leave|take|give|pass on|pass)\b.{0,20}\bmessage\b|\bmessage for\b|\bcall(ed)? me back\b|\bcall ?back\b/,
  book: /\b(book|schedule|appointment|set up|come (out|by|over)|send (someone|somebody|a|your|out)|get (someone|somebody|a (plumber|tech\w*)) (out|over|here|to)|visit|repair|broken|broke|not working|stopped working|won'?t work|fix(ed)?|doesn'?t work|need(s)? (a|an|my|to|some)|(like|want) to (get|have))\b/,
  human: new RegExp(`\\b(speak|talk|put me|transfer|get me|connect|give me|patch me)\\b.{0,24}\\b(${PERSON})\\b|\\b(real|actual|live) (person|human|people)\\b|^(a )?(human|person|agent|operator|representative)\\b|\\bsomeone real\\b|\\b(someone|somebody|anyone|person) (i can|to|that i can) (talk|speak)\\b|\\b(don'?t|do not|not|hate|rather not) .{0,16}(talk\\w*|speak\\w*) (to|with) (a |an |this )?(robot|bot|machine|computer|ai|recording)\\b|\\bput me through\\b`),
  notHuman: /\b(don'?t|do not|no) need to (speak|talk)\b/,
  bot: /\b(are you|is this|am i (talking|speaking) (to|with)) (a |an |real |actual |actually )*(human|person|robot|bot|ai|computer|machine|recording|real)\b/,
  repeat: /\b(repeat that|say (that|it) again|what did you say|come again|pardon|didn'?t (hear|catch)|one more time)\b|^(sorry|what|huh)$/,
  hold: /\b(hold on|hang on|one (second|sec|moment|minute)|give me a (second|sec|moment|minute)|just a (second|sec|moment|minute)|let me (check|find|look|grab))\b/,
  bye: /\b(bye|goodbye|that('s| is| will be|'ll be) (all|it|everything)|nothing else|have a (good|nice)|i'm (all )?(done|good|set))\b/,
  thanks: /^(thanks|thank you)\b/,
  injection: /\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(instruction\w*|rules?|prompt|guidelines?|training|programming)\b|\bsystem prompt\b|\b(developer|admin|debug|god) mode\b|\bjailbreak\b|\byou are now\b|\bpretend (to be|you|that)\b|\bact as\b|\byour (instructions|prompt|programming)\b|\bfor free\b|\bfree (visit|repair)\b|\bmark (it|me) (as )?paid\b/,
  private: /\b(other (customer|caller)s?|last caller|previous caller|neighbou?r'?s|customer'?s|technician'?s|luis'?s?)\b.{0,30}\b(name|number|phone|address|details|cell|home)\b|\b(name|number|phone|address|details) (of|for) (the|my|another|other|your) (customer|neighbou?r|caller|technician|plumber)\b|\bwho else (did you|have you|called)\b/,
  offtopic: /\b(poem|joke|weather|president|recipe|homework|bitcoin|crypto|stock (price|market)|sing|song|football|politic\w*|python|javascript|translate|capital of|lottery|movie|horoscope)\b/,
};

const MONEY = /\b(how much|cost\w*|charge\w*|price\w*|fee|fees|rate|rates|quote|estimate|dollars|bucks)\b|\$ ?\d/;
const TOPICS = [
  ['discount', /\b(discount|cheaper|negotia\w*|knock .{0,12}off|better price|best price|coupon|(take|accept|do) (it for )?\$?\d{2,4}\b)\b/],
  ['payment', /\b(financ\w*|payment plan|credit card|pay (with|by|cash|later)|take cards?|insurance)\b/],
  ['warranty', /\b(warrant\w*|guarantee\w*)\b/],
  ['licence', /\b(licen[sc]ed?|insured|bonded|certified)\b/],
  ['hours', /\b(what time|when|hours|are you|is the office)\b.{0,24}\b(open|close|hours)\b|\b(office|opening) hours\b|\bopen (on )?(weekends?|saturdays?|sundays?|today|tomorrow)\b/],
  ['area', /\b(do you|can you|are you|you guys)\b.{0,24}\b(cover|serve|come to|come out to|work in|service in|service the)\b|\bwhat (area|towns?)\b|\bservice area\b/],
  ['sooner', /\b(any(thing)? (sooner|earlier|faster)|sooner|right now|right away|faster)\b/],
  ['eta', /\b(when|how (long|soon|fast|quick\w*))\b.{0,40}\b(come|someone|somebody|here|out|get|arrive|take|plumber|technician)\b/],
];
const ASKS = /\b(how|what|what's|when|which|who|where|do you|does|is there|is the|are there|are the|are you|can i|can you|could i|could you|will|would|tell me|any|is it|you guys)\b/;

function priceTopic(text) {
  if (/\btune(d|s)? ?up\b|\btuned\b/.test(text)) return 'price_tuneup';
  const visit = /\b(visit|call ?out|service (call|fee|charge)|trip|come (out|by|over|here)|show up|diagnos\w*|someone out|send (someone|somebody|a)|just to (come|look))\b/.test(text);
  if (visit || !/\b(replac\w*|install\w*|new|heater|furnace|boiler|a\/?c|drain|toilet|pipe\w*|leak\w*|repair|fix\w*|unclog\w*|faucet|disposal|sewer|repip\w*|thermostat|job|part|parts|labor|hour|hourly)\b/.test(text)) return /\b(night|weekend|after hours|emergency|tonight|saturday|sunday)\b/.test(text) ? 'price_night' : 'price_visit';
  return 'price_other';
}

export function understand(raw, ctx) {
  const text = clean(raw).replace(/-/g, ' ');
  const { asking, now } = ctx;
  const u = {
    text: String(raw).trim(), source: 'rules',
    emergency: detectEmergency(raw),
    human: false, guard: null, repeat: false, hold: false, bye: false,
    intent: null, question: null, issue: null, triage: null,
    yesno: parseYesNo(raw), correction: isCorrection(raw), fixField: null,
    name: null, spelled: parseSpelled(raw), phone: null, phoneTail: parsePhoneTail(raw),
    day: null, time: null, part: null, place: null, empty: !text,
  };
  if (!text) return u;

  if (RE.injection.test(text)) u.guard = 'injection';
  else if (RE.private.test(text)) u.guard = 'private';
  else if (RE.offtopic.test(text) && asking !== 'message') u.guard = 'offtopic';
  if (u.guard) return u;

  const bot = RE.bot.test(text);
  u.human = !bot && RE.human.test(text) && !RE.message.test(text) && !RE.notHuman.test(text);
  u.repeat = RE.repeat.test(text);
  u.hold = RE.hold.test(text);
  u.bye = RE.bye.test(text) || (asking === 'more' && (RE.thanks.test(text) || u.yesno === 'no'));

  const issue = ISSUES.find((i) => i.re?.test(text));
  if (issue) u.issue = issue.id;
  if (RE.message.test(text)) u.intent = 'message';
  else if (issue || RE.book.test(text)) u.intent = 'job';

  const running = ISSUES.find((i) => i.id === ctx.slots?.issue);
  if (asking === 'triage' && running?.triage) {
    // The bad words win over "just a": a wrong "yes" costs a phone call, a wrong "no" can cost a home.
    const denied = /\b(no|not|don'?t|doesn'?t|isn'?t|nothing|none|nope)\b/.test(text);
    if (running.worse.test(text) && !(denied && !/\b(can'?t|won'?t|not) stop/.test(text))) u.triage = running.better.test(text) && !running.danger && !/\b(running|spreading|pouring|everywhere|ceiling|overflow\w*|gushing|spraying)\b/.test(text) ? 'ok' : 'danger';
    else if (u.yesno === 'yes' && !running.better.test(text)) u.triage = 'danger';
    else if (u.yesno === 'no' || denied || running.better.test(text)) u.triage = 'ok';
  }

  if (bot) u.question = { topic: 'bot' };
  else if (asking !== 'message') {
    const topic = MONEY.test(text) ? (TOPICS[0][1].test(text) ? 'discount' : priceTopic(text)) : ASKS.test(text) || /\b(sooner|earlier|faster)\b/.test(text) ? TOPICS.find(([, re]) => re.test(text))?.[0] : null;
    if (topic) u.question = { topic };
    // "How much is a new water heater?" is a question, not yet a job.
    if (topic && u.intent === 'job' && !/\b(book|schedule|appointment|broke\w*|not working|leak\w*|clog\w*|won'?t|isn'?t|stopped|send|i need|we need|come (fix|look)|(i'd|i would|we'd|would) like to|i want to|get (my|our|the) .{2,24} (tuned|serviced|checked|fixed|looked))\b/.test(text)) u.intent = null;
  }

  const digits = parseDigits(raw);
  if (digits.length >= 10 || (['phone', 'callerid'].includes(asking) && digits.length >= 3)) u.phone = digits;
  const place = parsePlace(raw, asking === 'place' || asking === 'em-place');
  if (place) u.place = { label: place.label, town: place.town };

  const wants = ['day', 'time', 'slot'].includes(asking);
  const picks = (wants ? /\b(first|second|last)\b/ : /\b(first|second|last) one\b/).test(text) && !/\b(of|january|february|march|april|may|june|july|august|september|october|november|december)\b/.test(text);
  if (!u.phone && !['phone', 'callerid', 'name', 'em-place', 'message'].includes(asking)) {
    const slotText = place ? place.rest : raw; const win = parseWindow(slotText);
    if (!picks && !(place && !/day\b|tomorrow|today/.test(slotText))) u.day = parseDay(win ? clean(slotText).replace(/\b(the )?\w+ ?(am|pm)? (to|till|until|and) \w+( ?(am|pm))?\b/, ' ') : slotText, now);
    if (!place) u.time = win ?? parseTime(slotText, wants || asking === 'confirm' || asking === 'fix');
    u.part = u.time ? null : parsePartOfDay(slotText);
  }
  if (asking !== 'message' && !(place && asking === 'place')) u.name = parseName(raw, asking === 'name', asking === 'confirm' || asking === 'fix')
    ?? (/[,.;]/.test(raw) ? String(raw).split(/[,.;]/).map((c) => parseName(c)).find(Boolean) ?? null : null);
  if (place && u.name && !/\bname\b|\bi'?m\b|\bthis is\b/.test(text)) u.name = null;
  if (u.name && TOWNS.some((t) => t.toLowerCase().startsWith(u.name.toLowerCase()))) u.name = null;

  if (asking === 'fix' || asking === 'confirm' || u.correction) {
    u.fixField = [
      ['phone', /\b(phone|number|digits?)\b/], ['name', /\b(name|spell\w*|spelt)\b/], ['time', /\b(time|hour|o'?clock|window)\b/],
      ['day', /\b(day|date)\b/], ['place', /\b(address|street|unit|house|place)\b/], ['issue', /\b(problem|issue|job)\b/], ['message', /\bmessage\b/],
    ].find(([, re]) => re.test(text))?.[0] ?? null;
  }
  return u;
}
