// A real PostgreSQL transaction protects each room revision, receipt and journal.
// Schema is provisioned once by SQL migration, never by an HTTP request.
export function postgresRepository(sql){
 return {transaction:fn=>sql.begin(async connection=>{
  // One fixed, parameter-free message. SETs must precede the snapshot
  // without starting it, since room reads then set REPEATABLE READ.
  await connection.unsafe("SET LOCAL search_path TO gg_glory_private, pg_temp; SET LOCAL statement_timeout='15000'");
  const tx={query:async(text,values=[])=>({rows:[...await connection.unsafe(text,values)]})};
  return fn(tx);
 }),close:()=>sql.end({timeout:5})};
}
