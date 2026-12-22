// Dates are local to Klang. Never fill a missing start time with a guessed slot.
export function campStart(event) {
  const { date, start_time: start } = event ?? {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const midnight = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== date) return NaN;
  if (start && !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(start)) return NaN;
  // A date without a time stays in the calendar but loses promotion that morning.
  return Date.parse(date + 'T' + (start || '00:00') + '+08:00');
}

export function nextCamp(events, now = Date.now()) {
  let next = null;
  for (const event of events) {
    // list_events returns public records and may omit the published flag.
    if (event?.status !== 'upcoming' || event.published === false) continue;
    const start = campStart(event);
    if (start > now && (!next || start < next.start)) next = { event, start };
  }
  return next;
}

// Owner-confirmed public notice only. Publishing this does not create a booking,
// a child record, an album or a new event in the staff system.
const announcement = {date: '2027-01-03', start_time: '12:00', status: 'upcoming'};

export function publicCamp(events, now = Date.now()) {
  // A staff entry for this day replaces the notice, even after a cancellation.
  const recorded = events.some(event => event?.date === announcement.date);
  return nextCamp(recorded ? events : [...events, announcement], now);
}
