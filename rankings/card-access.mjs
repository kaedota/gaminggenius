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

const revision=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const jpeg=(data,limit=546159)=>typeof data==='string'&&data.length<=limit&&
  /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(data);

// Only the dedicated public methods supply portraits for visitors and samples.
export async function publicPhoto(playerId,client) {
  if(!/^GG-\d{4,}$/.test(playerId))throw Error('Invalid player ID');
  const {api}=client||await member();
  const row=await api.rpc('gg_card_photo_public',{p_player_id:playerId});
  if(row===null)return null;
  if(row?.player_id!==playerId || !revision(row.version) || !jpeg(row.photo) ||
     Object.keys(row).some(k=>!['player_id','version','photo'].includes(k)))
    throw Error('Invalid public photo');
  return row.photo;
}

export async function thumbnails(ids,client) {
  const keys=[...new Set(ids)];
  if(!keys.length)return {};
  if(keys.length>32||keys.some(k=>!/^GG-\d{4,}$/.test(k)))throw Error('Invalid thumbnail selection');
  const {api}=client||await member();
  const rows=await api.rpc('gg_card_photo_thumbnails',{p_player_ids:keys});
  return Object.fromEntries(keys.filter(k=>jpeg(rows?.[k],10947)).map(k=>[k,rows[k]]));
}

export async function photoRequest({api,auth}, uid, playerId, change) {
  if (!uid || await sessionId(auth) !== uid) throw Error('AUTH_REQUIRED');
  const args = {p_player_id:playerId};
  if (change) Object.assign(args,{p_photo:change.photo,p_version:change.version,p_thumbnail:change.thumbnail??null});
  const row = await api.rpc(change?'gg_card_photo_publish':'gg_card_photo_get',args);
  if (row?.user_id !== uid || row.player_id !== playerId || await sessionId(auth) !== uid ||
      typeof row.is_public!=='boolean'||(row.is_public&&!row.photo)||
      (row.version !== null && !revision(row.version)) ||
      (row.photo !== null && (!row.version || !jpeg(row.photo))) ||
      (change && (!row.version || row.photo !== change.photo || row.is_public!==!!change.photo)))
    throw Error('Invalid photo response');
  return {photo:row.photo,version:row.version,isPublic:row.is_public};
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
    if (event === 'SIGNED_OUT'||!current || session?.user?.id !== current) invalidate('checking');
    // Defer all auth requests until the auth callback releases its lock.
    clearTimeout(timer);
    timer = setTimeout(refresh, 0);
  }
  async function check(version) {
    const client = await member();
    if (disposed || seq !== version) return;
    subscription ??= client.auth.onAuthStateChange(changed).data.subscription;
    let state;
    try {
      state=await readBinding(client, playerId);
      if (disposed || seq!==version)return;
      if (state.kind==='owner') {
        if (state.uid!==current) state.privateCard=await photoRequest(client,state.uid,playerId);
        return state;
      }
    } catch { state={kind:'unavailable'}; }
    if (!disposed && seq===version) state.publicPhoto=await publicPhoto(playerId,client);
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
    async savePhoto(uid,photo,version,thumbnail) {
      const client=await member();
      if (disposed || !uid || current!==uid) throw Error('AUTH_REQUIRED');
      let limit;
      try {
        return await Promise.race([
          photoRequest(client,uid,playerId,{photo,version,thumbnail}),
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
