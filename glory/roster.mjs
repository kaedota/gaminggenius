// Explicit trailing A/B means two slots for one player; ordinary names are not merged.
export function parseRoster(text, existing=[], uuid=()=>crypto.randomUUID()) {
  const canonical=name=>name.trim().replace(/\s+/g,' ').toLocaleLowerCase('en');
  const identities=new Map(existing.filter(e=>/^[AB]$/.test(e.slot||'')&&e.playerId).map(e=>[canonical(e.name),e.playerId]));
  return text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>{
    const parts=line.split('|').map(part=>part.trim());
    if(parts.length>1)return{id:uuid(),name:parts[0],playerId:parts[1]||null,slot:parts[2]||''};
    const suffix=/^(.+?)\s+([AB])$/i.exec(line);
    if(!suffix)return{id:uuid(),name:line,playerId:null,slot:''};
    const name=suffix[1].trim(),key=canonical(name);
    if(!identities.has(key))identities.set(key,uuid());
    return{id:uuid(),name,playerId:identities.get(key),slot:suffix[2].toUpperCase()};
  });
}
