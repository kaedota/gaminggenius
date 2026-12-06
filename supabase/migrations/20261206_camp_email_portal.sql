begin;
create table if not exists gg_camp.email_login_requests(id bigint generated always as identity primary key,email_hash text not null,ip_hash text not null,created_at timestamptz not null default now());
alter table gg_camp.email_login_requests enable row level security;
revoke all on gg_camp.email_login_requests from public,anon,authenticated;
create index if not exists camp_email_requests_time on gg_camp.email_login_requests(created_at);
create or replace function public.gg_camp_email_portal(p_action text,p jsonb default '{}')returns jsonb
language plpgsql security definer set search_path=pg_catalog,gg_camp,public as $$
declare v jsonb;r jsonb;pc gg_camp.parent_contacts;c gg_camp.children;em text;n timestamptz:=clock_timestamp();code text;
begin
 if p_action='save' then
  begin
   v:=public.gg_camp_service('save_child',jsonb_build_object('actor',p->>'actor','child',p->'child'));
   if v?'error'then raise exception using message=v->>'error';end if;
   select *into c from gg_camp.children where id=(p->'child'->>'id')::uuid;
   select *into pc from gg_camp.parent_contacts where child_id=c.id;
   em:=lower(trim(p->>'email'));
   if pc.child_id is not null and pc.email=em and pc.phone=c.parent_phone then return v||jsonb_build_object('email_unchanged',true);end if;
   r:=public.gg_camp_email('setup',jsonb_build_object('actor',p->>'actor','child_id',c.id,'email',em));
   if r?'error'then raise exception using message=r->>'error';end if;
   return v||r;
  exception when raise_exception then return jsonb_build_object('error',sqlerrm);
  end;
 elsif p_action='login' then
  perform pg_advisory_xact_lock(813312124);
  if exists(select 1 from gg_camp.email_login_requests where email_hash=p->>'email_hash'and created_at>n-interval '60 seconds')
   or(select count(*)from gg_camp.email_login_requests where email_hash=p->>'email_hash'and created_at>n-interval '24 hours')>=5
   or(select count(*)from gg_camp.email_login_requests where ip_hash=p->>'ip_hash'and created_at>n-interval '1 hour')>=10
   or(select count(*)from gg_camp.email_login_requests where created_at>n-interval '24 hours')>=100 then return jsonb_build_object('accepted',true);end if;
  insert into gg_camp.email_login_requests(email_hash,ip_hash)values(p->>'email_hash',p->>'ip_hash');
  delete from gg_camp.email_login_requests where created_at<n-interval '7 days';
  for pc in select x.*from gg_camp.parent_contacts x join gg_camp.children y on y.id=x.child_id join gg_camp.events e on e.id=y.event_id
   where x.email=p->>'email'and x.phone=y.parent_phone and e.date>=date_trunc('week',n at time zone 'Asia/Kuala_Lumpur')::date and e.date<date_trunc('week',n at time zone 'Asia/Kuala_Lumpur')::date+7 limit 12 loop
   if not exists(select 1 from gg_camp.mail_outbox where child_id=pc.child_id and kind='verify'and created_at>n-interval '60 seconds')then
    insert into gg_camp.mail_outbox(child_id,version,email,kind,occurred_at)values(pc.child_id,pc.version,pc.email,'verify',n);
   end if;
  end loop;
  return jsonb_build_object('accepted',true);
 end if;
 return jsonb_build_object('error','INVALID_ACTION');
end $$;
revoke all on function public.gg_camp_email_portal(text,jsonb)from public,anon,authenticated;
grant execute on function public.gg_camp_email_portal(text,jsonb)to service_role;
create or replace function gg_camp.dispatch_email_on_insert()returns trigger language plpgsql security definer set search_path=''as $$
begin
 begin perform gg_camp.dispatch_email();exception when others then null;end;
 return new;
end $$;
revoke all on function gg_camp.dispatch_email_on_insert()from public,anon,authenticated;
drop trigger if exists camp_mail_immediate_dispatch on gg_camp.mail_outbox;
create trigger camp_mail_immediate_dispatch after insert on gg_camp.mail_outbox for each statement execute function gg_camp.dispatch_email_on_insert();
commit;
