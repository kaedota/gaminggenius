begin;
create or replace function gg_camp.dispatch_email()returns bigint language plpgsql security definer set search_path='' as $$
declare k text;r bigint;
begin
 if not exists(select 1 from gg_camp.mail_outbox where state='pending')then return null;end if;
 select worker_token into k from gg_camp.mail_settings where singleton;
 select net.http_post(url:='https://fpogdariltzvqzbhrhnl.supabase.co/functions/v1/gg-camp',headers:=jsonb_build_object('Content-Type','application/json','x-gg-camp-mail-token',k),body:='{"action":"camp_email_worker"}'::jsonb,timeout_milliseconds:=60000)into r;
 return r;
end $$;
revoke all on function gg_camp.dispatch_email()from public,anon,authenticated;
select cron.schedule('gg-camp-email-dispatch','* * * * *','SELECT gg_camp.dispatch_email();');
commit;
