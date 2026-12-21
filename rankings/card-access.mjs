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

// Photos travel through authenticated POSTs only. Never build a public URL.
export async function photoRequest({api,auth}, uid, playerId, change) {
  if (!uid || await sessionId(auth) !== uid) throw Error('AUTH_REQUIRED');
  const args = {p_player_id:playerId};
  if (change) Object.assign(args,{p_photo:change.photo,p_version:change.version});
  const row = await api.rpc(change?'gg_card_photo_save':'gg_card_photo_get',args);
  if (row?.user_id !== uid || row.player_id !== playerId || await sessionId(auth) !== uid ||
      (row.version !== null && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row.version)) ||
      (row.photo !== null && (!row.version || typeof row.photo !== 'string' ||
        row.photo.length>546159 || !/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(row.photo))) ||
      (change && (!row.version || row.photo !== change.photo))) throw Error('Invalid photo response');
  return {photo:row.photo,version:row.version};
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
  async function check(version) {
    const client = await member();
    if (disposed || seq !== version) return;
    subscription ??= client.auth.onAuthStateChange(changed).data.subscription;
    const state=await readBinding(client, playerId);
    if (!disposed && seq===version && state.kind==='owner' && state.uid!==current)
      state.privateCard=await photoRequest(client,state.uid,playerId);
    return state;
  }
  async function refresh() {
    if (disposed) return;
    const version = ++seq;
    let timeout, state;
    try {
      state = await Promise.race([check(version), new Promise((_, reject) => {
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
    async savePhoto(uid,photo,version) {
      const client=await member();
      if (disposed || !uid || current!==uid) throw Error('AUTH_REQUIRED');
      let limit;
      try {
        return await Promise.race([
          photoRequest(client,uid,playerId,{photo,version}),
          new Promise((_,reject)=>{limit=setTimeout(()=>reject(Error('Save timeout')),15000)})
        ]);
      } finally {clearTimeout(limit)}
    },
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
