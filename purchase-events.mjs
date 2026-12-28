// Only an authenticated backend result matched to a checkout begun in this tab
// is eligible. No customer, bill URL or return-query data enters the event.
const idOK = id => typeof id === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);
const ttl = 30 * 60 * 1000;
const prefix = 'gg-recent-checkout-v1:';
// Some order responses only expose state and total. If extra evidence is
// present, reject contradictions before treating sen as MYR revenue.
function clearPayment(o) {
  return o.state === 'paid' && (o.currency === undefined || o.currency === 'MYR') &&
    !o.requires_staff_review && !o.refunded && !o.refunded_at &&
    !['review','pending','refunded','partial','partially_refunded'].includes(o.refund_state);
}

export function makeCheckoutObserver({store, now = Date.now, trackPurchase, trackFunnel}) {
  const safe = fn => (...args) => {
    try { return fn(...args); } catch { /* analytics cannot interrupt checkout */ }
  };
  const signal = (fn, ...args) => { Promise.resolve().then(() => fn(...args)).catch(() => {}); };
  function recent(service) {
    const value = JSON.parse(store.getItem(prefix + service) || '[]');
    if (!Array.isArray(value)) return [];
    return value.filter(x => idOK(x?.id) && Number.isSafeInteger(x.at) &&
      x.at <= now() && now() - x.at <= ttl);
  }
  function save(service, rows) {
    if (rows.length) store.setItem(prefix + service, JSON.stringify(rows.slice(-5)));
    else store.removeItem(prefix + service);
  }
  function begin(service, id) {
    if (!idOK(id)) return;
    const rows = recent(service);
    if (rows.some(x => x.id === id)) return;
    save(service, [...rows, {id, at:now()}]);
    signal(trackFunnel, service, service === 'pass' ? 'checkout_start' : 'payment_pending');
  }
  function observe(service, intentId, orderId, cents, approved, cancelled) {
    if (!idOK(intentId) || !idOK(orderId)) return;
    const rows = recent(service);
    if (!rows.some(x => x.id === intentId)) return;
    if (cancelled) { save(service, rows.filter(x => x.id !== intentId)); return; }
    if (!approved || !Number.isSafeInteger(cents) || cents <= 0) return;
    save(service, rows.filter(x => x.id !== intentId));
    signal(trackPurchase, {service, orderId, amount:cents / 100});
  }
  return {
    start: safe((service, action) => signal(trackFunnel, service, action)),
    redirect: safe((service, id) => {
      if (service === 'shop' || service === 'gaming') begin(service, id);
    }),
    awaitingShop: safe(id => idOK(id) && recent('shop').some(x => x.id === id)),
    shop: safe(o => observe('shop', o.id, o.id, o.total,
      clearPayment(o) && (o.paid === undefined || o.paid === true), o.state === 'cancelled')),
    gaming: safe(o => observe('gaming', o.id, o.id, o.total,
      clearPayment(o) && o.paid === true && o.booking_confirmed === true &&
      o.booking_payment_status === 'paid', o.state === 'cancelled')),
    pass: safe(({phase, record, order}) => {
      if (record?.stage !== 'purchase') return;
      if (phase === 'submitting') { begin('pass', record.requestId); return; }
      if (!order || record.requestId !== order.request_id) return;
      observe('pass', record.requestId, order.id, order.cents,
        phase === 'complete' && clearPayment(order) && order.currency === 'MYR' &&
        order.paid === true && order.issued === true,
        order.state === 'void');
    })
  };
}

export async function checkoutObserver() {
  if (location.hostname !== 'gaminggenius.my' || navigator.doNotTrack === '1' ||
      navigator.globalPrivacyControl === true || globalThis['ga-disable-G-CYS5Q3VHJT'] === true) return null;
  const {trackPurchase, trackFunnel} = await import('./attribution.mjs');
  return makeCheckoutObserver({store:sessionStorage, trackPurchase, trackFunnel});
}
