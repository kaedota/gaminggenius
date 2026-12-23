// Run on the operator's machine only. The SQL contains reversible roster data.
import {randomUUID} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {realpath, lstat, writeFile} from 'node:fs/promises';
import {isAbsolute, relative, resolve, dirname, basename, join, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {fetchRoster} from './qx-roster-check.mjs';
import {buildRoom} from '../supabase/functions/gg-glory/core/queuex-room.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
function inside(parent, file) {
  const rel = relative(parent,file);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..'+sep);
}

async function privateTarget(output) {
  if (typeof output !== 'string' || !isAbsolute(output) || !output.endsWith('.sql'))
    throw Error('Choose an absolute .sql path outside the repository.');
  const root = await realpath(project);
  const file = join(await realpath(dirname(output)),basename(output));
  if (inside(project,resolve(output)) || inside(root,file))
    throw Error('The private SQL file must stay outside the repository.');
  try { await lstat(file); }
  catch (error) { if(error.code === 'ENOENT') return file; throw error; }
  throw Error('Output already exists. Choose a new file.');
}

const jsonb = data => "convert_from(decode('" + Buffer.from(JSON.stringify(data),'utf8').toString('hex') + "','hex'),'UTF8')::jsonb";
const eligible = (event,id) => event?.id === id && event.visibility === 'public' &&
  ['upcoming','live'].includes(event.status);

export async function prepareRoom({output, env=process.env, request=fetch}) {
  const target = await privateTarget(output);
  const {GG_QUEUEX_API_KEY:key, GG_QUEUEX_EVENT_ID:eventId} = env;
  let denied = false;
  // fetchRoster validates the event ID. Also refuse a restricted or ended
  // event before the first roster request, not just before writing the file.
  const guarded = async (url,init) => {
    const response = await request(url,init);
    if (response.ok && url === 'https://api.queuex.co/v1/events/'+eventId) {
      const body = await response.json();
      if (!eligible(body?.data,eventId)) {
        denied = true;
        throw Error('Event unavailable');
      }
      return Response.json(body);
    }
    return response;
  };
  const {event,players} = await fetchRoster({key,eventId,request:guarded}).catch(error=>{
    if (denied) throw Error('A matching public upcoming or live event ID is required.');
    throw error;
  });
  if (!eligible(event,eventId)) throw Error('Event unavailable.');
  const roomId = randomUUID();
  const mode = key.startsWith('qx_test_') ? 'test' : 'live';
  const {state,config} = buildRoom({roomId,eventId,title:event.name,mode,players});
  if ([state,config].some(data=>JSON.stringify(data).includes(key))) throw Error('Unsafe event data.');
  const sql = [
    'BEGIN;',
    "INSERT INTO gg_glory_private.glory_events(id,state) VALUES ('"+roomId+"',"+jsonb(state)+");",
    "INSERT INTO gg_glory_private.br_rooms(id,config) VALUES ('"+roomId+"',"+jsonb(config)+");",
    'COMMIT;', ''
  ].join('\n');
  if (await privateTarget(output) !== target) throw Error('Output directory changed.');
  await writeFile(target,sql,{encoding:'utf8',mode:0o600,flag:'wx'});
  return roomId;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.length !== 3) {
    console.error('Usage: node tools/qx-prepare-room.mjs /absolute/private/new-room.sql');
    process.exitCode = 2;
  } else {
    try { console.log(await prepareRoom({output:process.argv[2]})); }
    catch {
      console.error('No import was run. Check the new private .sql path, read-only credentials and public upcoming/live event.');
      process.exitCode = 1;
    }
  }
}
