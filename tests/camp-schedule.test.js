import test from 'node:test';
import assert from 'node:assert/strict';
import { nextCamp, publicCamp } from '../camp-schedule.mjs';

const event = { status: 'upcoming', date: '2027-01-03', start_time: '12:00' };
const now = Date.parse('2027-01-03T03:59:59Z');

test('Next camp follows Malaysia time, even for visitors outside Malaysia', () => {
  assert.equal(nextCamp([event], now).start, now + 1000);
  assert.equal(nextCamp([event], now + 1000), null);
  assert.equal(nextCamp([{ ...event, start_time: '12:00:00' }], now).start, now + 1000);
});

test('Missing time cannot imply a slot later today', () => {
  const dateOnly = { ...event, start_time: null };
  assert.equal(nextCamp([dateOnly], now), null);
  assert.equal(nextCamp([dateOnly], Date.parse('2027-01-02T15:59:59Z')).event, dateOnly);
});

test('Only the nearest future public session is promoted, regardless of API order', () => {
  const later = { ...event, date: '2027-01-10' };
  const list = [later, event];
  assert.equal(nextCamp(list, now).event, event);
  assert.equal(nextCamp(list, now + 1000).event, later);
  assert.deepEqual(list, [later, event]);
});

test('No invented date for unconfirmed, unpublished, invalid, past or empty results', () => {
  const exceptions = [
    { published: false }, { status: 'completed' }, { status: 'active' }, { status: 'cancelled' },
    { date: null }, { date: '2027-02-29' }, { start_time: '24:88' }, { date: '2026-12-20' },
  ];
  assert.equal(nextCamp(exceptions.map(extra => ({ ...event, ...extra })), now), null);
  assert.equal(nextCamp([], now), null);
});

test('The announced session expires at noon MYT on Sunday, 3 January', () => {
  const start = Date.parse('2027-01-03T12:00:00+08:00');
  assert.equal(publicCamp([], start - 1).start, start);
  assert.equal(publicCamp([], start), null);
  const later = { ...event, date: '2027-01-10' };
  assert.equal(publicCamp([later], start).event, later);
});

test('An earlier public session wins and staff updates replace the notice', () => {
  const today = Date.parse('2026-12-22T14:00:00+08:00');
  const earlier = { ...event, date: '2026-12-27' };
  assert.equal(publicCamp([earlier], today).event, earlier);
  const revised = { ...event, start_time: '15:00' };
  assert.equal(publicCamp([revised], today).event, revised);
  assert.equal(publicCamp([{ ...event, status: 'cancelled' }], today), null);
  assert.equal(publicCamp([{ ...event, published: false }], today), null);
});
