// Every fact the agent may state lives here. If it is not in this file (or came
// from a tool result), the agent must not say it. All of it is invented.

export const COMPANY = {
  name: 'Pipwell Plumbing and Air',
  agent: 'Robin',
  onCall: 'Luis',
  openDays: [1, 2, 3, 4, 5], // Monday to Friday
  openHour: 8,
  closeHour: 17,
  hoursText: 'Monday to Friday, 8 AM to 5 PM',
};
export const TOWNS = ['Cedar Hollow', 'Milbrook', 'Stony Ford'];

// Arrival windows for regular visits.
export const WINDOWS = [
  { id: '08:00', end: '10:00', part: 'morning' },
  { id: '10:00', end: '12:00', part: 'morning' },
  { id: '13:00', end: '15:00', part: 'afternoon' },
  { id: '15:00', end: '17:00', part: 'afternoon' },
];
export const DAYS_AHEAD = 21;

// The only prices on file. Anything else: "a person will tell you".
export const PRICES = {
  visit: { amount: 89, say: 'A weekday visit is 89 dollars. That covers finding the problem. You get the repair price before any work starts.' },
  night: { amount: 159, say: 'A night or weekend visit is 159 dollars. That covers finding the problem. You get the repair price before any work starts.' },
  tuneup: { amount: 129, say: 'A tune-up is 129 dollars, for heating or cooling.' },
};

const RUNNING = {
  worse: /\b(running|run|spreading|pouring|gushing|spraying|everywhere|fast|faster|soak\w*|lots|a lot|can(no|')?t stop|won'?t stop|not stopping|ceiling|bad|overflow\w*|backing up|coming up|coming out|over the floor|on the floor)\b/,
  better: /\b(slow\w*|drip\w*|drop\w*|small|little|bit|minor|just a|just|only|bucket|now and then|stopped|not leaking|none|nothing)\b/,
};
// What the caller needs. triage: one question that separates a normal visit from an emergency.
// urgentAs: the issue it becomes when the answer is bad. danger: goes straight to the safety line.
export const ISSUES = [
  { id: 'burst-pipe', label: 'burst pipe', urgent: true, re: null },
  { id: 'flooding', label: 'water flooding in', urgent: true, re: null },
  { id: 'sewage', label: 'sewage backup', urgent: true, re: /\bsewage\b|\bsewer\b.{0,20}\b(back\w*|coming|smell\w*)\b/ },
  { id: 'frozen-pipe', label: 'frozen pipe', urgent: true, re: /\bpipes?\b.{0,14}\b(froze\w*|freezing)\b|\bfrozen pipes?\b/ },
  { id: 'no-water', label: 'no water in the house', urgent: true, re: /\b(no|don'?t have any|without) (running )?water\b(?! (leak|damage|heater|pressure))/ },
  { id: 'tuneup-ac', label: 'AC tune-up', re: /\b(a\/?c|air con\w*|cooling|air)\b.{0,30}\b(tune ?up|tuned|service\w*|check\w*|maintenance|inspect\w*|clean\w*)\b|\b(tune ?up|tuned|service|check ?up|maintenance|inspection|clean\w*)\b.{0,30}\b(a\/?c|air con\w*|cooling)\b/ },
  { id: 'tuneup-heat', label: 'furnace tune-up', re: /\b(furnace|heat\w*|boiler)\b(?! ?(is|isn'?t|not|won'?t)).{0,30}\b(tune ?up|tuned|service\w*|check\w*|maintenance|inspect\w*|clean\w*)\b|\b(tune ?up|tuned|service|check ?up|maintenance|inspection|clean\w*)\b.{0,30}\b(furnace|heating|heater|boiler)\b/ },
  { id: 'tuneup', label: 'tune-up', re: /\btune ?up\b|\bseasonal (service|check\w*)\b/ },
  { id: 'water-heater-new', label: 'new water heater', re: /\b(new|replac\w*|install\w*|swap)\b.{0,20}\bwater heater\b|\bwater heater\b.{0,20}\b(replac\w*|install\w*)\b/ },
  { id: 'water-heater', label: 'water heater problem', re: /\bwater heater\b|\bhot water\b/, when: /\bleak\w*|drip\w*|water (on|under|around)\b/, urgentAs: 'flooding',
    triage: 'Is water running out of it right now, or is it a slow drip?', ...RUNNING },
  { id: 'no-heat', label: 'no heat', urgent: true, danger: 'gas',
    re: /\bno heat\w*\b|\bwithout heat\b|\b(heat|heating|heater|furnace|boiler|heat pump|radiators?)\b.{0,24}\b(out|off|not|isn'?t|won'?t|doesn'?t|stopped|quit|died|dead|broke\w*|down|nothing|cold air|went)\b|\b(house|home|place|it'?s|we'?re|i'?m|kids are) (is )?(freezing|so cold)\b|\bbroken (heater|furnace|boiler|heat\w*)\b|\bfix\w*.{0,12}\b(heat\w*|furnace|boiler)\b/,
    triage: 'Before I send someone, do you smell any gas?', worse: /\b(smell\w*|gas|rotten|a bit|a little|slight\w*|maybe|think so|faint)\b/, better: /\b(nothing|none|no smell)\b/ },
  { id: 'ac', label: 'AC not cooling', re: /\b(a\/?c|air con\w*|cooling|ac unit)\b/ },
  { id: 'drain', label: 'clogged drain', re: /\b(clog\w*|drain\w*|block(ed|age)|snak(e|ed|ing)|backed up|backing up|plugged)\b/, urgentAs: 'sewage',
    triage: 'Is anything overflowing right now?', ...RUNNING },
  { id: 'toilet', label: 'toilet repair', re: /\btoilet\b/, urgentAs: 'flooding', triage: 'Is it overflowing right now?', ...RUNNING },
  { id: 'leak', label: 'water leak', re: /\b(leak\w*|drip\w*|puddle|wet (ceiling|floor|wall)|water (is |keeps )?(coming|running))\b/, urgentAs: 'flooding',
    triage: 'Is water running or spreading right now, or is it a slow drip?', ...RUNNING },
  { id: 'disposal', label: 'garbage disposal', re: /\bdisposal\b/ },
  { id: 'fixture', label: 'faucet, sink or shower repair', re: /\b(tap|faucet|sink|shower\w*|bath ?(tub)?|spigot|hose bib|sump pump|water pressure|water softener)\b/ },
  { id: 'thermostat', label: 'thermostat problem', re: /\bthermostat\b/ },
  { id: 'pipe', label: 'pipe repair', re: /\bpipes?\b/ },
];

// Safety wording is based on public guidance (links in README). A real client
// must approve these lines before any live use.
export const SAFETY = {
  gas: { label: 'gas smell', line: "This could be dangerous. Please leave the house now. Don't touch any switches or flames. Once you're outside, call 911 or your gas company." },
  fire: { label: 'fire or smoke', line: "Get everyone out now, and call 911 from outside. Don't go back in." },
  co: { label: 'carbon monoxide alarm', line: "Get everyone outside into fresh air now, then call 911. Don't go back in." },
  flood: { label: 'water flooding in', line: 'Okay, first things first. If you can reach it safely, turn off the main water valve. Stay away from any water near outlets.' },
  electric: { label: 'electrical danger', line: "Don't touch it. If you can reach the breaker safely, switch it off. If you see smoke or flames, get out and call 911." },
  intruder: { label: 'break-in', line: 'If you are in danger, call 911 now, and stay somewhere safe.' },
  medical: { label: 'medical emergency', line: 'Please hang up and call 911 now. They can help faster than I can.' },
};
