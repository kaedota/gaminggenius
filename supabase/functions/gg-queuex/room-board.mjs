import {createBoard} from './board.mjs';

// Invoked only after the native room's access checks. No viewer controls
// which upstream event, host key, or cache namespace is used.
export function createRoomBoard({key,eventId,roomId,shared,now=Date.now,request=fetch,ggSpectators=false}) {
  const mode=key?.startsWith('qx_test_') ? 'test' : 'live';
  const enabled=/^qx_(live|test)_[\w-]+$/.test(key) && /^evt_[\w-]{1,196}$/.test(eventId) &&
    /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(roomId);
  let last, inflight;
  async function load(checkpoint) {
    const worker=createBoard({key,eventId,checkpoint,now,request,withProgress:true,ggSpectators});
    const response=await worker(new Request('https://gg.invalid/board'));
    const body=await response.json();
    const until=now()+Math.max(500,Math.min(15000,body.refreshAfterMs ?? 15000));
    return {until,body,status:response.status,checkpoint:await worker.capture()};
  }
  return async room=>{
    if (!enabled || room?.id!==roomId || room.archived!==false ||
        room.queuex?.mode!==mode || room.queuex.eventId!==eventId) return null;
    if (!last || last.until<=now()) {
      inflight ??= shared(load).finally(()=>{inflight=null;});
      last=await inflight;
    }
    if (last.until<=now() || last.status!==200 || last.body?.event?.id!==eventId ||
        last.body.test!==(mode==='test')) return null;
    // Keep refresh metadata absolute so unchanged snapshots retain a stable digest.
    const {refreshAfterMs,...board}=last.body;
    return {...board,nextRefreshAt:last.until};
  };
}
