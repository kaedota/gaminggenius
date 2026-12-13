// A real PostgreSQL transaction protects each room revision, receipt and journal.
// Schema is provisioned once by SQL migration, never by an HTTP request.
export function postgresRepository(sql){
 return {transaction:fn=>sql.begin(async connection=>{
  await connection.unsafe('SET LOCAL search_path TO gg_glory_private, pg_temp');
  await connection.unsafe("SET LOCAL statement_timeout='15000'");
  const tx={query:async(text,values=[])=>({rows:[...await connection.unsafe(text,values)]})};
  return fn(tx);
 }),close:()=>sql.end({timeout:5})};
}
