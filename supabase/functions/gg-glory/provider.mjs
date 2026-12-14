import {makeChallonge} from './core/glory/challonge.mjs';
import {createHash} from 'node:crypto';
import {providerErrorMetadata} from './core/glory/provider-errors.mjs';
const fail=code=>{throw Error(code);};
const validSlug=value=>typeof value==='string'&&/^gg_glory_[a-f0-9]{32}_(?:[a-z]|g\d+|final)$/.test(value);
export function eventSources(state){
 const groups=state?.apiGroups;
 return [...(groups?.sources||[]),...(groups?.pendingSources||[]),...(groups?.retiredSources||[]),...(groups?.finalSource?[groups.finalSource]:[])]
  .map(s=>s?.slug).filter(validSlug);
}
// A URL prefix alone is not authorization: every source must already be
// checkpointed in THIS server-owned event before reads or writes can occur.
export function productionProvider(repo,eventId,{key='',fetchImpl=fetch,deadline=Date.now()+105000}={}){
 const boundedFetch=async(url,options)=>{
  const remaining=deadline-Date.now();if(remaining<1500)fail('CHALLONGE_OPERATION_DEADLINE');
  return fetchImpl(url,{...options,signal:AbortSignal.any([options.signal,AbortSignal.timeout(Math.min(12000,remaining))].filter(Boolean))});
 };
 const base=makeChallonge({key,allowed:[],fetchImpl:boundedFetch});
 async function owned(slug){
  if(!validSlug(slug))fail('CHALLONGE_SOURCE_NOT_OWNED');
  const state=await repo.transaction(async tx=>(await tx.query('SELECT state FROM glory_events WHERE id=$1',[eventId])).rows[0]?.state);
  if(!state||!eventSources(state).includes(slug))fail('CHALLONGE_SOURCE_NOT_OWNED');
  if(deadline-Date.now()<1500)fail('CHALLONGE_OPERATION_DEADLINE');
 }
 return {configured:base.configured,allowed:[],connectionContext:key?createHash('sha256').update('gg-glory-provider-context-v1\0'+key).digest('hex'):null,
  errorMetadata:error=>providerErrorMetadata(error,{secret:key}),
  inspectSource:async slug=>{await owned(slug);return base.inspectSource(slug);},
  readForReview:async slug=>{await owned(slug);return base.readForReview(slug);},
  read:async slug=>{await owned(slug);return base.read(slug);},
  readMatch:async(slug,id)=>{await owned(slug);return base.readMatch(slug,id);},
  create:async attributes=>{await owned(attributes?.url);return base.create(attributes);},
  participants:async(slug,...args)=>{await owned(slug);return base.participants(slug,...args);},
  updateSettings:async(slug,...args)=>{await owned(slug);return base.updateSettings(slug,...args);},
  score:async(slug,...args)=>{await owned(slug);return base.score(slug,...args);},
  control:async(slug,...args)=>{await owned(slug);return base.control(slug,...args);},
 };
}
