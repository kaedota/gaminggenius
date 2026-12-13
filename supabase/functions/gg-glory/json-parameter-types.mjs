// Core query() uses the PGlite-compatible contract: JSON parameters are already
// encoded JSON text. postgres.js otherwise JSON.stringify()s that text AGAIN
// after Parse/Describe identifies OID 3802, storing a JSON scalar string.
export const gloryJsonType={
 to:3802,
 from:[114,3802],
 serialize(value){
  if(typeof value==='string'){JSON.parse(value);return value;}
  return JSON.stringify(value);
 },
 parse:JSON.parse,
};
