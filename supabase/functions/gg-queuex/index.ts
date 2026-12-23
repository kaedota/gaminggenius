import postgres from 'npm:postgres@3.4.7';
import { postgresRepository } from '../gg-glory/postgres-repo.mjs';
import { gloryJsonType } from '../gg-glory/json-parameter-types.mjs';
import { createBoard } from './board.mjs';
import { createWebhook } from './webhook.mjs';
import { createRosterJob } from './roster.mjs';
import { saveEvent } from './bridge.mjs';

const env = (name: string) => Deno.env.get('GG_QUEUEX_' + name) || '';
const key = env('API_KEY');
const eventId = env('EVENT_ID');
const roomId = env('ROOM_ID');
const mode = key.startsWith('qx_test_') ? 'test' : key.startsWith('qx_live_') ? 'live' : '';
const board = createBoard({key,eventId});
const database = Deno.env.get('SUPABASE_DB_URL');
const repo = database && roomId ? postgresRepository(postgres(database, {
  prepare:false, max:1, idle_timeout:5, connect_timeout:3,
  ssl:{rejectUnauthorized:true}, types:{gloryJson:gloryJsonType}
})) : null;
const webhook = createWebhook({
  eventId, mode, roomId, secret:env('WEBHOOK_SECRET'),
  save: async (event: Parameters<typeof saveEvent>[1]) => {
    if (!repo) throw Error('NOT_CONFIGURED');
    // A valid signature alone never makes a private event public.
    if (event.type === 'event.cancelled') return saveEvent(repo,event);
    const current = await board.currentEvent();
    if (!current) return;
    if (current.status === 'completed' && ['match.started','match.called'].includes(event.type)) return;
    await saveEvent(repo,event);
  }
});
const rosterJob = createRosterJob({repo,key,eventId,roomId,secret:env('ROSTER_SECRET')});
Deno.serve((request: Request) => {
  if (new URL(request.url).pathname.endsWith('/roster-sync')) return rosterJob(request);
  return request.method === 'POST' ? webhook(request) : board(request);
});
