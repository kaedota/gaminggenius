begin;
create table if not exists gg_camp.parent_contacts(
 child_id uuid primary key references gg_camp.children, email text not null,
 phone text not null, version uuid not null default gen_random_uuid(), verified_at timestamptz,
 updated_at timestamptz not null default now(), check(length(email)<=254)
);
create table if not exists gg_camp.mail_outbox(
 id uuid primary key default gen_random_uuid(), child_id uuid not null references gg_camp.children,
 version uuid not null, email text not null, kind text not null check(kind in('verify','checkin','checkout')),
 occurred_at timestamptz not null, state text not null default 'pending',
 created_at timestamptz not null default now(), sent_at timestamptz, lease uuid,
 unique(child_id,version,kind,occurred_at)
);
create table if not exists gg_camp.mail_settings(singleton boolean primary key default true check(singleton),worker_token text not null);
alter table gg_camp.mail_outbox add column if not exists claimed_at timestamptz;
insert into gg_camp.mail_settings(singleton,worker_token)values(true,gen_random_uuid()::text||gen_random_uuid()::text)on conflict do nothing;
alter table gg_camp.parent_contacts enable row level security;
alter table gg_camp.mail_outbox enable row level security;
alter table gg_camp.mail_settings enable row level security;
revoke all on gg_camp.parent_contacts,gg_camp.mail_outbox,gg_camp.mail_settings from public,anon,authenticated;

create or replace function public.gg_camp_email(p_action text,p jsonb default '{}')returns jsonb
language plpgsql security definer set search_path=pg_catalog,gg_camp,public as $$
declare c gg_camp.children; e gg_camp.events; pc gg_camp.parent_contacts; m gg_camp.mail_outbox; v jsonb; n timestamptz:=clock_timestamp(); em text;
begin
 if p_action='worker_auth' then return jsonb_build_object('ok',exists(select 1 from gg_camp.mail_settings where worker_token=p->>'token')); end if;
 if p_action='setup' then
  select * into c from gg_camp.children where id=(p->>'child_id')::uuid for update;
  if not found then return jsonb_build_object('error','CHILD_NOT_FOUND');end if;
  em:=lower(trim(p->>'email'));
  if em is null or length(em)>254 or em!~'^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$'then return jsonb_build_object('error','INVALID_EMAIL');end if;
  select * into pc from gg_camp.parent_contacts where child_id=c.id;
  if exists(select 1 from gg_camp.mail_outbox where child_id=c.id and kind='verify' and created_at>n-interval '60 seconds') or (select count(*)from gg_camp.mail_outbox where child_id=c.id and kind='verify'and created_at>n-interval '24 hours')>=5 then return jsonb_build_object('error','RATE_LIMITED');end if;
  insert into gg_camp.parent_contacts(child_id,email,phone)values(c.id,em,c.parent_phone)
   on conflict(child_id)do update set email=excluded.email,phone=excluded.phone,version=gen_random_uuid(),verified_at=null,updated_at=n returning *into pc;

  insert into gg_camp.audit(actor,action,target)values((p->>'actor')::uuid,'parent_email_setup',c.id);
  return jsonb_build_object('saved',true);
 elsif p_action='staff_status' then
  select coalesce(jsonb_agg(jsonb_build_object('child_id',pc.child_id,'email',pc.email,'verified',pc.verified_at is not null and pc.phone=c.parent_phone,
   'last_state',(select state from gg_camp.mail_outbox where child_id=c.id order by created_at desc limit 1))),'[]')into v
  from gg_camp.children c join gg_camp.parent_contacts pc on pc.child_id=c.id where c.event_id=(p->>'event_id')::uuid;
  return jsonb_build_object('contacts',v);
 elsif p_action in('confirm','view')then
  select * into m from gg_camp.mail_outbox where id=(p->>'id')::uuid;
  if not found then return jsonb_build_object('error','EMAIL_LINK_EXPIRED');end if;
  select * into c from gg_camp.children where id=m.child_id;
  select * into pc from gg_camp.parent_contacts where child_id=c.id for update;
  select * into e from gg_camp.events where id=c.event_id;
  if pc.version is distinct from m.version or pc.email is distinct from m.email or pc.phone is distinct from c.parent_phone
   or e.date is null
   or (m.kind='verify'and m.created_at<n-interval '24 hours'and pc.verified_at is null)
   then return jsonb_build_object('error','EMAIL_LINK_EXPIRED');end if;
  if p_action in('confirm','view') then update gg_camp.parent_contacts set verified_at=coalesce(verified_at,n)where child_id=c.id returning *into pc;end if;
  if pc.verified_at is null then return jsonb_build_object('error','EMAIL_CONFIRM_REQUIRED');end if;
  if e.date<date_trunc('week',n at time zone 'Asia/Kuala_Lumpur')::date or e.date>=date_trunc('week',n at time zone 'Asia/Kuala_Lumpur')::date+7 then
   if p_action='confirm'and m.kind='verify'and e.date>=date_trunc('week',n at time zone 'Asia/Kuala_Lumpur')::date+7 then return jsonb_build_object('verified',true,'child',null,'upcoming',true);end if;
   return jsonb_build_object('error','EMAIL_LINK_EXPIRED');
  end if;
  select jsonb_build_object('id',c.id,'name',c.name,'event',jsonb_build_object('title',e.title,'date',e.date,'start_time',to_char(e.start_time,'HH24:MI')),'checkin_at',c.checkin_at,'checkout_at',c.checkout_at,
   'checkin_photo',(select to_jsonb(z)from(select id,path,mime from gg_camp.assets where child_id=c.id and event_id=c.event_id and kind='checkin'and c.checkin_at is not null and invalidated_at is null and expires_at>n order by created_at desc limit 1)z),
   'checkout_photo',(select to_jsonb(z)from(select id,path,mime from gg_camp.assets where child_id=c.id and event_id=c.event_id and kind='checkout'and c.checkout_at is not null and invalidated_at is null and expires_at>n order by created_at desc limit 1)z))into v;
  return jsonb_build_object('child',v);
 elsif p_action='claim' then
  update gg_camp.mail_outbox set state='review'where state='sending'and claimed_at<n-interval '15 minutes';
  for m in select *from gg_camp.mail_outbox where state='pending'order by created_at for update skip locked limit 20 loop
   select *into c from gg_camp.children where id=m.child_id;
   select *into pc from gg_camp.parent_contacts where child_id=c.id;
   select *into e from gg_camp.events where id=c.event_id;
   if pc.version is distinct from m.version or pc.phone is distinct from c.parent_phone or e.date is null
    or e.date<date_trunc('week',n at time zone 'Asia/Kuala_Lumpur')::date or(m.kind<>'verify'and e.date>=date_trunc('week',n at time zone 'Asia/Kuala_Lumpur')::date+7)
    or(m.kind='verify'and m.created_at<n-interval '24 hours')
    or(m.kind<>'verify'and(m.occurred_at is distinct from case when m.kind='checkin'then c.checkin_at else c.checkout_at end))then
    update gg_camp.mail_outbox set state='cancelled'where id=m.id;continue;
   end if;
   update gg_camp.mail_outbox set state='sending',lease=gen_random_uuid(),claimed_at=n where id=m.id returning *into m;
   return jsonb_build_object('mail',to_jsonb(m));
  end loop;
  return jsonb_build_object('mail',null);
 elsif p_action='finish' then
  update gg_camp.mail_outbox set state=case when(p->>'sent')::boolean then'sent'else'review'end,sent_at=case when(p->>'sent')::boolean then n else null end
   where id=(p->>'id')::uuid and lease=(p->>'lease')::uuid and state='sending';return '{}';
 end if;
 return jsonb_build_object('error','INVALID_ACTION');
end $$;
revoke all on function public.gg_camp_email(text,jsonb)from public,anon,authenticated;
grant execute on function public.gg_camp_email(text,jsonb)to service_role;

create or replace function gg_camp.queue_attendance_mail()returns trigger language plpgsql security definer set search_path=pg_catalog,gg_camp as $$
declare pc gg_camp.parent_contacts;
begin
 select *into pc from gg_camp.parent_contacts where child_id=new.id and phone=new.parent_phone;
 if not found then return new;end if;
 if new.checkin_at is not null and new.checkin_at is distinct from old.checkin_at then
  insert into gg_camp.mail_outbox(child_id,version,email,kind,occurred_at)values(new.id,pc.version,pc.email,'checkin',new.checkin_at)on conflict do nothing;
 end if;
 if new.checkout_at is not null and new.checkout_at is distinct from old.checkout_at then
  insert into gg_camp.mail_outbox(child_id,version,email,kind,occurred_at)values(new.id,pc.version,pc.email,'checkout',new.checkout_at)on conflict do nothing;
 end if;return new;
end $$;
revoke all on function gg_camp.queue_attendance_mail()from public,anon,authenticated;
drop trigger if exists camp_attendance_email on gg_camp.children;
create trigger camp_attendance_email after update on gg_camp.children for each row execute function gg_camp.queue_attendance_mail();
commit;

begin;
create or replace function public.gg_camp_account_children(p_email text)returns jsonb
language plpgsql security definer set search_path=pg_catalog,gg_camp as $$
declare v jsonb;n timestamptz:=clock_timestamp();
begin
 if p_email is null or length(p_email)>254 or p_email<>lower(trim(p_email))then return jsonb_build_object('error','AUTH_REQUIRED');end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'event',jsonb_build_object('title',e.title,'date',e.date,'start_time',to_char(e.start_time,'HH24:MI')),'checkin_at',c.checkin_at,'checkout_at',c.checkout_at,
  'checkin_photo',(select to_jsonb(z)from(select id,path,mime from gg_camp.assets where child_id=c.id and event_id=c.event_id and kind='checkin'and c.checkin_at is not null and invalidated_at is null and expires_at>n order by created_at desc limit 1)z),
  'checkout_photo',(select to_jsonb(z)from(select id,path,mime from gg_camp.assets where child_id=c.id and event_id=c.event_id and kind='checkout'and c.checkout_at is not null and invalidated_at is null and expires_at>n order by created_at desc limit 1)z))order by e.date,c.name),'[]')into v
 from gg_camp.children c join gg_camp.events e on e.id=c.event_id join gg_camp.parent_contacts pc on pc.child_id=c.id
 where pc.email=p_email and pc.phone=c.parent_phone
 and e.date>=date_trunc('week',n at time zone 'Asia/Kuala_Lumpur')::date and e.date<date_trunc('week',n at time zone 'Asia/Kuala_Lumpur')::date+7;
 return jsonb_build_object('children',v);
end $$;
revoke all on function public.gg_camp_account_children(text)from public,anon,authenticated;
grant execute on function public.gg_camp_account_children(text)to service_role;
commit;
