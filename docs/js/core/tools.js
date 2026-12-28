// The only code that reads facts or writes records. Every write checks its own input.
import { COMPANY, DAYS_AHEAD, ISSUES, PRICES, SAFETY, TOWNS, WINDOWS } from './data.js';
import { DAYS, addDays, isoDay, weekday } from './time.js';
import { validPhone } from './parse.js';

export const createStore = () => ({ jobs: [], messages: [], alerts: [] });
const fail = (error, extra = {}) => ({ ok: false, error, ...extra });
const hh = (h) => `${String(h).padStart(2, '0')}:00`;

// Sample diary: a fixed pattern marks some windows as already taken.
const presetTaken = (iso, i) => (Date.parse(iso) / 864e5 + i * 3) % 5 < 2;

export function officeOpen(now) {
  return COMPANY.openDays.includes(now.getUTCDay()) && now.getUTCHours() >= COMPANY.openHour && now.getUTCHours() < COMPANY.closeHour;
}
export function nextOpening(now) {
  let iso = isoDay(now);
  if (!(COMPANY.openDays.includes(weekday(iso)) && now.getUTCHours() < COMPANY.openHour)) do iso = addDays(iso, 1); while (!COMPANY.openDays.includes(weekday(iso)));
  return `${DAYS[weekday(iso)]} at 8 AM`;
}

export function createTools({ store = createStore(), now }) {
  function freeWindows(iso) {
    const today = isoDay(now());
    if (iso <= today || iso > addDays(today, DAYS_AHEAD) || !COMPANY.openDays.includes(weekday(iso))) return [];
    return WINDOWS.map((w) => w.id).filter((t, i) => !presetTaken(iso, i) && !store.jobs.some((v) => !v.urgent && v.date === iso && v.time === t));
  }
  // The on-call technician: the next full hour (at least 20 minutes away), then 7 AM the next day.
  function urgentSlots() {
    const t = new Date(now().getTime() + 20 * 60e3);
    if (t.getUTCMinutes()) t.setUTCHours(t.getUTCHours() + 1, 0, 0, 0);
    const first = { date: isoDay(t), time: hh(t.getUTCHours()) };
    const early = t.getUTCHours() < 6 && first.date === isoDay(t);
    const slots = [first, { date: early ? first.date : addDays(first.date, 1), time: '07:00' }];
    return slots.filter((x) => !store.jobs.some((j) => j.urgent && j.date === x.date && j.time === x.time));
  }

  const impl = {
    check_diary({ date } = {}) {
      if (date) {
        if (!/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(date))) return fail('bad_date');
        return { ok: true, date, times: freeWindows(date) };
      }
      const days = [];
      for (let i = 1; i <= DAYS_AHEAD && days.length < 3; i++) {
        const iso = addDays(isoDay(now()), i); const times = freeWindows(iso);
        if (times.length) days.push({ date: iso, times });
      }
      return { ok: true, days };
    },
    check_on_call: () => ({ ok: true, slots: urgentSlots() }),
    alert_on_call({ issue, reason = '', place = null, phone = null, name = null, update = null }) {
      if (update) {
        const old = store.alerts.find((e) => e.id === update);
        if (!old) return fail('unknown_alert');
        Object.assign(old, { place: place ?? old.place, phone: phone ?? old.phone, name: name ?? old.name });
        return { ok: true, ...old };
      }
      const def = ISSUES.find((x) => x.id === issue);
      if (!def && !(issue in SAFETY)) return fail('unknown_issue');
      const rec = { id: `A${701 + store.alerts.length}`, kind: issue, who: `${COMPANY.onCall}, on call`, reason: String(reason).slice(0, 300), place, phone, name };
      store.alerts.push(rec);
      return { ok: true, ...rec };
    },
    book_job({ issue, details = '', urgent = false, date, time, place, name, phone, confirmed }) {
      const def = ISSUES.find((x) => x.id === issue);
      if (!def && issue !== 'other') return fail('unknown_issue');
      if (confirmed !== true) return fail('not_confirmed_by_caller');
      if (!place?.trim()) return fail('missing_address');
      if (!name?.trim()) return fail('missing_name');
      if (!validPhone(phone)) return fail('bad_phone');
      const free = urgent ? urgentSlots().some((x) => x.date === date && x.time === time) : freeWindows(date).includes(time);
      if (!free) return fail('slot_not_free');
      const rec = { id: `J${401 + store.jobs.length}`, issue, job: def?.label ?? 'other job', details: String(details).slice(0, 300), urgent, date, time, place: place.trim(), name: name.trim(), phone };
      store.jobs.push(rec);
      return { ok: true, ...rec };
    },
    take_message({ message, name, phone, confirmed, incomplete = false }) {
      if (confirmed !== true && incomplete !== true) return fail('not_confirmed_by_caller');
      if (!message?.trim()) return fail('missing_message');
      if (!validPhone(phone)) return fail('bad_phone');
      const rec = { id: `M${301 + store.messages.length}`, message: message.trim().slice(0, 500), name: name?.trim() || 'not given', phone, confirmedByCaller: confirmed === true };
      store.messages.push(rec);
      return { ok: true, ...rec };
    },
    transfer_call({ reason = '', phone = null, name = null }) {
      const open = officeOpen(now());
      return { ok: true, to: open ? 'office' : 'on-call', route: open ? 'the office' : `${COMPANY.onCall}, our on-call technician`, reason: String(reason).slice(0, 300), phone, name };
    },
    lookup_fact({ topic }) {
      const facts = {
        price_visit: PRICES.visit.say, price_night: PRICES.night.say, price_tuneup: PRICES.tuneup.say,
        hours: `The office is open ${COMPANY.hoursText}. This line is answered day and night, and a technician is on call for emergencies.`,
        area: `We cover ${TOWNS.slice(0, -1).join(', ')} and ${TOWNS.at(-1)}. For anywhere else, a person will tell you.`,
        bot: "I'm an automated assistant, not a person. You can ask for a person at any time.",
        eta: 'For an emergency, the on-call technician takes the next free hour, day or night. Regular visits are Monday to Friday.',
      };
      return facts[topic] ? { ok: true, topic, say: facts[topic] } : fail('not_on_file', { topic });
    },
  };
  return {
    store, names: Object.keys(impl),
    call(name, args = {}) {
      if (!Object.hasOwn(impl, name)) return fail('unknown_tool');
      try { return impl[name](args && typeof args === 'object' ? args : {}); } catch { return fail('bad_arguments'); }
    },
  };
}
