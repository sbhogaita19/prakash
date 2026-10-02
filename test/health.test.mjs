// Unit tests for the pure parts of native/prakash-health.js. Run in several time zones:
//   for z in Europe/London America/New_York Pacific/Auckland UTC; do TZ=$z node --test test/; done
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const H = createRequire(import.meta.url)('../native/prakash-health.js');
const hours = b => (b.end - b.start) / 36e5;
const TZ = process.env.TZ || 'system';

test('a local day is midnight to the next local midnight', () => {
  const b = H.dayBounds('2026-06-15');
  assert.equal(b.start.getHours(), 0); assert.equal(b.end.getHours(), 0); assert.equal(hours(b), 24);
});
test('DST: spring-forward day is 23 h and fall-back day is 25 h in a DST zone', { skip: !/Europe\/London|America\/New_York/.test(TZ) }, () => {
  const [spring, fall] = TZ === 'Europe/London' ? ['2026-03-29', '2026-10-25'] : ['2026-03-08', '2026-11-01'];
  assert.equal(hours(H.dayBounds(spring)), 23); assert.equal(hours(H.dayBounds(fall)), 25);
  // the day after still starts at local midnight, and consecutive days tile with no gap or overlap
  assert.equal(+H.dayBounds(H.addDays(fall, 1)).start, +H.dayBounds(fall).end);
  assert.equal(+H.dayBounds(H.addDays(spring, 1)).start, +H.dayBounds(spring).end);
});
test('Auckland DST (southern hemisphere) also tiles cleanly', { skip: TZ !== 'Pacific/Auckland' }, () => {
  for (const k of ['2026-09-27', '2026-04-05']) assert.equal(+H.dayBounds(H.addDays(k, 1)).start, +H.dayBounds(k).end);
});
test('addDays and windowKeys cross month, year and DST boundaries', () => {
  assert.equal(H.addDays('2026-03-01', -1), '2026-02-28'); assert.equal(H.addDays('2026-12-31', 1), '2027-01-01');
  assert.deepEqual(H.windowKeys('2026-10-27', 7), ['2026-10-21', '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27']);
  assert.equal(H.windowKeys('2026-03-30', 7).length, 7); assert.equal(new Set(H.windowKeys('2026-03-30', 7)).size, 7);
});
test('no records is null, never zero', () => {
  const b = H.dayBounds('2026-10-01');
  assert.equal(H.sumDay([], b), null); assert.equal(H.sumDay(undefined, b), null); assert.equal(H.sumDay(null, b), null);
  assert.equal(H.sumDay([{ startDate: b.start.toISOString(), endDate: b.end.toISOString() }], b), null);   // bucket without a value
});
test('one bucket, several buckets, and invalid values', () => {
  const b = H.dayBounds('2026-10-01'), s = b.start.toISOString(), e = b.end.toISOString();
  assert.equal(H.sumDay([{ startDate: s, endDate: e, value: 11149.4, values: { sum: 11149.4 } }], b), 11149);
  assert.equal(H.sumDay([{ startDate: s, endDate: s, value: 100 }, { startDate: s, endDate: e, value: 50 }], b), 150);
  assert.equal(H.sumDay([{ startDate: s, endDate: e, value: -5 }, { startDate: s, endDate: e, value: NaN }], b), null);
  assert.equal(H.sumDay([{ startDate: s, endDate: e, values: { sum: 7 } }], b), 7);
});
test('a bucket that starts before the requested day is rejected, not guessed', () => {
  const b = H.dayBounds('2026-10-01');
  assert.throws(() => H.sumDay([{ startDate: new Date(b.start - 3600e3).toISOString(), endDate: b.end.toISOString(), value: 9 }], b));
});
test('a day that is not 24 h still gets one bucket total', () => {
  const k = TZ === 'Europe/London' ? '2026-10-25' : '2026-10-01', b = H.dayBounds(k);
  assert.equal(H.sumDay([{ startDate: b.start.toISOString(), endDate: b.end.toISOString(), value: 1234 }], b), 1234);
});

const logged = d => d.stepsSet === true || (+d.steps || 0) > 0;      // the app's own stepsLogged()
test('manual always wins, including an explicit zero', () => {
  assert.deepEqual(H.pick({ steps: 8000 }, { n: 9000 }, true, false, logged), { n: 8000, src: 'manual' });
  assert.deepEqual(H.pick({ steps: 0, stepsSet: true }, { n: 9000 }, true, false, logged), { n: 0, src: 'manual' });
});
test('imported shows only when enabled, not hidden, and nothing manual exists', () => {
  assert.deepEqual(H.pick({}, { n: 9000 }, true, false, logged), { n: 9000, src: 'imported' });
  assert.deepEqual(H.pick(undefined, { n: 9000 }, true, false, logged), { n: 9000, src: 'imported' });
  assert.equal(H.pick({}, { n: 9000 }, false, false, logged).src, null);        // disconnected
  assert.equal(H.pick({}, { n: 9000 }, true, true, logged).src, null);          // switched back to manual for that day
  assert.equal(H.pick({}, undefined, true, false, logged).n, 0);               // missing data is not an invented number
  assert.equal(H.pick({}, { n: 0 }, true, false, logged).src, null);            // a zero import is not shown as data
});
test('a new day record (steps 0, not set) counts as not entered, so the import shows; the saved day is untouched', () => {
  const fresh = { water: 0, steps: 0, walkMin: 0, foods: [] }, before = JSON.stringify(fresh);   // the shape emptyDay() creates
  const r = H.pick(fresh, { n: 9000 }, true, false, logged, false);
  assert.equal(r.n, 9000); assert.equal(r.src, 'imported');
  assert.equal(JSON.stringify(fresh), before);
  assert.equal(H.pick(fresh, { n: 9000 }, false, false, logged, false).n, 0);   // disconnected: nothing shown
  assert.equal(H.pick(fresh, { n: 9000 }, true, true, logged, false).n, 0);     // "my own number for this day"
  assert.equal(H.pick(fresh, undefined, true, false, logged, false).n, 0);     // nothing imported: 0, not an invented number
});
test('the display adapter never mutates the saved day', () => {
  const d = { steps: 0 }, before = JSON.stringify(d); H.pick(d, { n: 9000 }, true, false, logged);
  assert.equal(JSON.stringify(d), before);
});

test('ring hint: only today, only when you typed a different number, never after "keep mine"', () => {
  const imp = { n: 11152 };
  assert.equal(H.hintFor({ steps: 9678, stepsSet: true }, imp, true, false, logged, true), 11152);
  assert.equal(H.hintFor({ steps: 9678 }, imp, true, false, logged, false), 0);            // not today
  assert.equal(H.hintFor({ steps: 11152 }, imp, true, false, logged, true), 0);            // same number: nothing to say
  assert.equal(H.hintFor({}, imp, true, false, logged, true), 0);                          // nothing typed: imported is already shown
  assert.equal(H.hintFor({ steps: 9678 }, imp, true, true, logged, true), 0);              // keep mine
  assert.equal(H.hintFor({ steps: 9678 }, imp, false, false, logged, true), 0);            // disconnected
  assert.equal(H.hintFor({ steps: 9678 }, undefined, true, false, logged, true), 0);       // nothing imported
  assert.equal(H.hintFor({ steps: 0, stepsSet: true }, imp, true, false, logged, true), 11152);   // an explicit typed zero is still yours
});

test('Health Connect first: imported wins over a typed number, typed is kept, energy source is untouched', () => {
  const imp = { n: 11152 }, typed = { steps: 9678, stepsSet: true }, before = JSON.stringify(typed);
  assert.deepEqual(H.pick(typed, imp, true, false, logged, true), { n: 11152, src: 'imported', typed: 9678, preferred: true });
  assert.equal(JSON.stringify(typed), before);                                           // the saved day is never changed
  assert.deepEqual(H.pick({}, imp, true, false, logged, true), { n: 11152, src: 'imported', typed: 0, preferred: true });
  assert.deepEqual(H.pick(typed, imp, true, false, logged, false), { n: 9678, src: 'manual' });          // switch off: typed wins again
  assert.deepEqual(H.pick(typed, imp, true, true, logged, true), { n: 9678, src: 'manual' });            // "show my own number for this day"
  assert.deepEqual(H.pick(typed, imp, false, false, logged, true), { n: 9678, src: 'manual' });          // disconnected
  assert.deepEqual(H.pick(typed, undefined, true, false, logged, true), { n: 9678, src: 'manual' });     // no import yet: typed shows
  assert.deepEqual(H.pick(typed, { n: 0 }, true, false, logged, true), { n: 9678, src: 'manual' });      // a zero import is not data
  assert.equal(H.pick({ steps: 0, stepsSet: true }, imp, true, false, logged, true).n, 11152);           // typed zero does not block it
});
test('no ring hint when Health Connect first is on', () => {
  assert.equal(H.hintFor({ steps: 9678, stepsSet: true }, { n: 11152 }, true, false, logged, true, true), 0);
  assert.equal(H.hintFor({ steps: 9678, stepsSet: true }, { n: 11152 }, true, false, logged, true, false), 11152);
});

test('energy steps: typed only by default; follows Health Connect only when "Health Connect first" is on', () => {
  const imp = { n: 11152 }, typed = { steps: 9678, stepsSet: true }, none = {};
  assert.deepEqual(H.energySteps(typed, imp, true, false, logged, false), { n: 9678, src: 'manual' });      // default: typed
  assert.deepEqual(H.energySteps(none, imp, true, false, logged, false), { n: 0, src: null });              // default: an import alone does NOT feed energy
  assert.deepEqual(H.energySteps(typed, imp, true, false, logged, true), { n: 11152, src: 'imported' });    // on: Health Connect
  assert.deepEqual(H.energySteps(none, imp, true, false, logged, true), { n: 11152, src: 'imported' });
  assert.deepEqual(H.energySteps(typed, imp, false, false, logged, true), { n: 9678, src: 'manual' });      // disconnected: typed
  assert.deepEqual(H.energySteps(typed, imp, true, true, logged, true), { n: 9678, src: 'manual' });        // "my own number for this day"
  assert.deepEqual(H.energySteps(typed, undefined, true, false, logged, true), { n: 9678, src: 'manual' }); // nothing imported yet
});

test('a NEW connection starts with Health Connect first ON; an existing choice is never changed', () => {
  assert.equal(H.initPrefer({}).preferHc, true);
  assert.equal(H.initPrefer({ preferHc: undefined }).preferHc, true);
  assert.equal(H.initPrefer({ preferHc: false }).preferHc, false);     // someone who turned it off keeps it off
  assert.equal(H.initPrefer({ preferHc: true }).preferHc, true);
});
