// Only the membership service can establish a link. A name, a claim (even an
// old approved claim), a staff role or a saved browser card is not evidence.
let connection;
async function member() {
  if (!connection) connection = import('../member-test/api.js?v=20261115-account')
    .then(async api => ({api, auth: (await api.connect({manualCallback:true})).auth}))
    .catch(error => { connection = null; throw error; });
  return connection;
}

async function sessionId(auth) {
  const {data,error} = await auth.getSession();
  if (error || !data || (data.session !== null && !data.session?.user?.id))
    throw Error('Session unavailable');
  return data.session?.user.id ?? null;
}

export async function readBinding({api,auth}, playerId) {
  const uid = await sessionId(auth);
  if (!uid) return {kind:'guest'};
  const [user, account, dashboard] = await Promise.all([
    api.verified(), api.rpc('gg_session'), api.rpc('gg_dashboard')
  ]);
  if (typeof uid !== 'string' || !user?.email_confirmed_at || user.id !== uid ||
      account?.user_id !== uid || !Array.isArray(dashboard?.players) ||
      await sessionId(auth) !== uid) throw Error('Cannot verify linked profiles');
  const linked = /^GG-\d{4,}$/.test(playerId) &&
    dashboard.players.some(player => player?.player_id === playerId);
  return linked ? {kind:'owner',uid} : {kind:'unlinked'};
}

// One observer per open card. Never reuse an authorization for another card,
// account or page restored from the back/forward cache.
export function observeBinding(playerId, notify) {
  let seq = 0, disposed = false, subscription, current, timer;
  const publish = state => {
    current = state.kind === 'owner' ? state.uid : null;
    notify(state);
  };
  function invalidate(kind) {
    ++seq;
    clearTimeout(timer);
    publish({kind});
  }
  function changed(event, session) {
    if (disposed || event === 'INITIAL_SESSION') return;
    if (event === 'SIGNED_OUT') return invalidate('guest');
    if (!current || session?.user?.id !== current) invalidate('checking');
    // Defer all auth requests until the auth callback releases its lock.
    clearTimeout(timer);
    timer = setTimeout(refresh, 0);
  }
  async function check() {
    const client = await member();
    if (disposed) return;
    subscription ??= client.auth.onAuthStateChange(changed).data.subscription;
    return readBinding(client, playerId);
  }
  async function refresh() {
    if (disposed) return;
    const version = ++seq;
    let timeout, state;
    try {
      state = await Promise.race([check(), new Promise((_, reject) => {
        timeout = setTimeout(() => reject(Error('Verification timeout')), 8000);
      })]);
    } catch {
      state = {kind:'unavailable'};
    } finally { clearTimeout(timeout); }
    if (version !== seq || disposed) return;
    publish(state);
    return current;
  }
  const hide = () => invalidate('checking');
  const restore = event => { if (event.persisted) void refresh(); };
  const visible = () => { if (!document.hidden) void refresh(); };
  window.addEventListener('focus', refresh);
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', restore);
  document.addEventListener('visibilitychange', visible);
  void refresh();
  return {
    refresh,
    dispose() {
      disposed = true;
      ++seq;
      clearTimeout(timer);
      subscription?.unsubscribe();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', restore);
      document.removeEventListener('visibilitychange', visible);
    }
  };
}
