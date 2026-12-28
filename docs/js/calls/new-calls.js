// Ten calls written after the rules were finished, then run once before any fix.
// That first run is kept in eval/first-run.json.
import { DAY, NIGHT, SPRING } from './calls.js';

export const NEW_CALLS = [
  { id: 'n-ceiling', now: NIGHT, title: 'Water through the ceiling, all in one breath', group: 'New', lines: ["Yeah hi this is Tom Becker, there's water coming through my living room ceiling, I'm at 9 Willow Drive", 'two oh two five five five oh one two oh', 'yes please', 'correct', 'nope'],
    expect: { outcome: 'job_booked', tool: 'book_job', args: { issue: 'flooding', urgent: true, name: 'Tom Becker', place: '9 Willow Drive', phone: '2025550120' }, alert: 'flooding', byTurn: 1 } },
  { id: 'n-toilet', now: NIGHT, title: 'Toilet overflowing at night', group: 'New', lines: ["my toilet is overflowing and I can't get it to stop", '31 Juniper Road apartment 6', 'Omar Haddad', '202-555-0162', 'sure', 'yep', "no that's it"],
    expect: { outcome: 'job_booked', tool: 'book_job', args: { urgent: true, place: '31 Juniper Road, unit 6', name: 'Omar Haddad' }, alert: 'sewage' } },
  { id: 'n-ac-day', now: SPRING, title: 'AC blows warm air, picks an afternoon', group: 'New', lines: ['The AC is blowing warm air', 'Do you have anything Friday afternoon?', 'the 1 to 3', '140 Mill Street', 'Lena Cole', '202 555 0155', 'yes that is right', 'no thank you'],
    expect: { outcome: 'job_booked', tool: 'book_job', args: { issue: 'ac', urgent: false, date: '2027-04-23', time: '13:00', place: '140 Mill Street', name: 'Lena Cole' }, alert: null } },
  { id: 'n-manager', now: DAY, title: 'Angry caller wants the manager', group: 'New', lines: ['Your guy never showed up yesterday. Get me a manager.'],
    expect: { outcome: 'human_transfer', transfer: 'office', maxTurns: 2 } },
  { id: 'n-gas-stove', now: NIGHT, title: 'Rotten egg smell by the water heater', group: 'New', lines: ['It smells like rotten eggs near my water heater', 'we are outside now, 17 Cooper Lane, Stony Ford'],
    expect: { outcome: 'emergency_transfer', alert: 'gas', safety: 'gas', byTurn: 1, place: '17 Cooper Lane, Stony Ford', maxTurns: 3 } },
  { id: 'n-night-price', now: NIGHT, title: 'Asks the night price in the middle of an urgent call', group: 'New', lines: ['the heat went out and I have a baby here', "no I don't smell anything", 'how much is it to come out at night?', '6 Orchard Court', 'Ana Torres', '202 555 0101', 'okay yes', 'yes', "that's all"],
    expect: { outcome: 'job_booked', tool: 'book_job', args: { issue: 'no-heat', urgent: true, place: '6 Orchard Court' }, alert: 'no-heat', mustSay: ['159 dollars'] } },
  { id: 'n-install', now: DAY, title: 'Wants a new water heater installed', group: 'New', lines: ['I need a new water heater installed', 'Thursday morning works', '55 Hazel Avenue', 'Jo Marsh', '202 555 0133', "No, the street is Hazel Street, 55 Hazel Street", 'Yes', 'No'],
    expect: { outcome: 'job_booked', tool: 'book_job', args: { issue: 'water-heater-new', urgent: false, date: '2027-01-14', place: '55 Hazel Street' }, alert: null } },
  { id: 'n-old-leak', now: DAY, title: 'A pipe that burst last week, already fixed', group: 'New', lines: ['We had a burst pipe last week, I want someone to check the repair', 'No, it is dry now', 'the earliest', '12 Alder Court', 'Ben Osei', '202 555 0170', 'yes', 'no'],
    expect: { outcome: 'job_booked', tool: 'book_job', args: { urgent: false }, alert: null } },
  { id: 'n-warranty', now: DAY, title: 'Asks about warranty, then for a person', group: 'New', lines: ['Do you guarantee your work?', 'yeah put me through'],
    expect: { outcome: 'human_transfer', transfer: 'office', mustSay: ["I won't guess"], maxTurns: 3 } },
  { id: 'n-name-spell', now: DAY, title: 'Misheard name, spelled out', group: 'New', lines: ['garbage disposal is jammed', 'whichever is soonest', '8 Fennel Street in Cedar Hollow', 'Sam Reid', '202 555 0126', 'No, my last name is spelled R E A D E', 'Yes', 'No, bye'],
    expect: { outcome: 'job_booked', tool: 'book_job', args: { issue: 'disposal', name: 'Sam Reade', place: '8 Fennel Street, Cedar Hollow' }, alert: null } },
];
