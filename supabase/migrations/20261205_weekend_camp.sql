-- Weekend Camp is isolated from memberships, booking, payments and rankings.
begin;
create schema if not exists gg_camp;
revoke all on schema gg_camp from public,anon,authenticated;
create table if not exists gg_camp.events(
 id uuid primary key default gen_random_uuid(),title text not null check(length(title)between 1 and 100),
 date date,start_time time,duration_minutes int not null default 180 check(duration_minutes=180),
 capacity int not null default 12 check(capacity between 1 and 12),
 status text not null default 'upcoming' check(status in('upcoming','active','completed')),
 published boolean not null default false,description text not null default '' check(length(description)<=2000),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table if not exists gg_camp.children(
 id uuid primary key default gen_random_uuid(),event_id uuid not null references gg_camp.events,
 name text not null check(length(name)between 1 and 80),age int not null check(age between 7 and 12),
 parent_phone text not null check(parent_phone~'^\+601[0-9]{8,9}$'),
 pickup_name text not null check(length(pickup_name)between 1 and 80),
 checkin_at timestamptz,checkout_at timestamptz,checkout_pickup_name text,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 check(checkout_at is null or checkin_at is not null and checkout_at>=checkin_at)
);
create index if not exists camp_children_phone on gg_camp.children(parent_phone,event_id);
create table if not exists gg_camp.sessions(
 id uuid primary key,phone text not null,token_hash text not null check(token_hash~'^[a-f0-9]{64}$'),
 code_hash text not null check(code_hash~'^[a-f0-9]{64}$'),ip_hash text not null,
 eligible boolean not null,delivered boolean not null default false,attempts int not null default 0,
 created_at timestamptz not null default now(),code_expires_at timestamptz not null default now()+interval '5 minutes',
 verified_at timestamptz,expires_at timestamptz not null default now()+interval '8 hours'
);
create index if not exists camp_sessions_phone on gg_camp.sessions(phone,created_at);
create index if not exists camp_sessions_ip on gg_camp.sessions(ip_hash,created_at);
create table if not exists gg_camp.uploads(
 id uuid primary key,path text unique not null,event_id uuid not null references gg_camp.events,
 child_id uuid references gg_camp.children,kind text not null check(kind in('checkin','checkout','activity')),
 mime text not null check(mime in('image/jpeg','image/png','image/webp','video/mp4','video/webm')),
 bytes int not null check(bytes>0 and bytes<=52428800),actor uuid not null,
 created_at timestamptz not null default now(),registered_at timestamptz,revoked_at timestamptz,attendance_at timestamptz,
 check(kind='activity' and child_id is null or kind in('checkin','checkout')and child_id is not null),
 check(kind='activity' or mime like 'image/%'),check(mime not like 'image/%' or bytes<=10485760)
);
create table if not exists gg_camp.assets(
 id uuid primary key references gg_camp.uploads(id),path text unique not null,event_id uuid not null references gg_camp.events,
 child_id uuid references gg_camp.children,kind text not null check(kind in('checkin','checkout','activity')),
 mime text not null,bytes int not null,public boolean not null default false,
 consent_actor uuid,consent_at timestamptz,invalidated_at timestamptz,created_at timestamptz not null default now(),expires_at timestamptz not null default now()+interval '30 days',
 check(not public or kind='activity'and child_id is null and consent_actor is not null and consent_at is not null)
);
create table if not exists gg_camp.requests(id uuid primary key,actor uuid not null,payload jsonb not null,result jsonb not null,created_at timestamptz not null default now());
create table if not exists gg_camp.audit(id bigint generated always as identity primary key,actor uuid not null,action text not null,target uuid,detail jsonb not null default '{}',created_at timestamptz not null default now());
alter table gg_camp.events enable row level security;
alter table gg_camp.children enable row level security;
alter table gg_camp.sessions enable row level security;
alter table gg_camp.uploads enable row level security;
alter table gg_camp.assets enable row level security;
alter table gg_camp.requests enable row level security;
alter table gg_camp.audit enable row level security;
revoke all on all tables in schema gg_camp from public,anon,authenticated;
revoke all on all sequences in schema gg_camp from public,anon,authenticated;
insert into gg_camp.events(id,title,description,published)values('10000000-0000-4000-8000-000000000001','Weekend Camp · 第一期','7–12岁 · 星期日 · 3小时 · 最多12人。Beyblade、Switch与桌游小组轮换。日期及时间待公布。',true)on conflict(id)do nothing;

create or replace function public.gg_camp_service(p_action text,p jsonb default '{}')returns jsonb
language plpgsql security definer set search_path=pg_catalog,gg_camp,public as $$
declare s gg_camp.sessions; e gg_camp.events;c gg_camp.children;u gg_camp.uploads;a gg_camp.assets;r gg_camp.requests;
 aid uuid;cid uuid;eid uuid;now_at timestamptz:=clock_timestamp();v jsonb;rows_json jsonb;is_eligible boolean;kind_value text;actor_value uuid;
begin
 if p is null or jsonb_typeof(p)<>'object' then return jsonb_build_object('error','INVALID_INPUT');end if;
 if p_action='list_events' then
  select coalesce(jsonb_agg(to_jsonb(x)order by x.date asc nulls last,x.created_at desc),'[]')into v from(select id,title,date,to_char(start_time,'HH24:MI')start_time,duration_minutes,capacity,status,published,description,created_at from gg_camp.events where published)x;
  return jsonb_build_object('events',v);
 elsif p_action='event_album' then
  select *into e from gg_camp.events where id=(p->>'event_id')::uuid and published;
  if not found then return jsonb_build_object('error','EVENT_NOT_FOUND');end if;
  select coalesce(jsonb_agg(to_jsonb(x)order by x.created_at desc),'[]')into v from(select id,path,mime,kind,created_at from gg_camp.assets where event_id=e.id and kind='activity'and child_id is null and public and consent_at is not null and consent_actor is not null and invalidated_at is null and expires_at>now_at)x;
  return jsonb_build_object('event',to_jsonb(e),'media',v);
 elsif p_action='start_parent' then
  -- Persistent serialisation prevents simultaneous requests bypassing any quota.
  perform pg_advisory_xact_lock(813312122);
  select *into s from gg_camp.sessions where id=(p->>'session_id')::uuid;
  if found then
   if s.phone<>p->>'phone' or s.token_hash<>p->>'token_hash' then return jsonb_build_object('error','INVALID_INPUT');end if;
   return jsonb_build_object('session_id',s.id,'expires_at',s.code_expires_at,'send',false);
  end if;
  if exists(select 1 from gg_camp.sessions where phone=p->>'phone'and created_at>now_at-interval '60 seconds')
   or(select count(*)from gg_camp.sessions where phone=p->>'phone'and created_at>=date_trunc('day',now_at at time zone 'Asia/Kuala_Lumpur')at time zone 'Asia/Kuala_Lumpur')>=5
   or(select count(*)from gg_camp.sessions where ip_hash=p->>'ip_hash'and created_at>now_at-interval '1 hour')>=20
   or(select count(*)from gg_camp.sessions where created_at>=date_trunc('day',now_at at time zone 'Asia/Kuala_Lumpur')at time zone 'Asia/Kuala_Lumpur')>=100
  then return jsonb_build_object('error','RATE_LIMITED');end if;
  select exists(select 1 from gg_camp.children where parent_phone=p->>'phone')into is_eligible;
  -- Supersede earlier grants for this browser/phone only once a new request is issued.
  update gg_camp.sessions set code_expires_at=least(code_expires_at,now_at)where phone=p->>'phone'and verified_at is null;
  insert into gg_camp.sessions(id,phone,token_hash,code_hash,ip_hash,eligible,created_at,code_expires_at,expires_at)
   values((p->>'session_id')::uuid,p->>'phone',p->>'token_hash',p->>'code_hash',p->>'ip_hash',is_eligible,now_at,now_at+interval '5 minutes',now_at+interval '8 hours')returning *into s;
  return jsonb_build_object('session_id',s.id,'expires_at',s.code_expires_at,'send',is_eligible);
 elsif p_action='parent_delivery' then
  update gg_camp.sessions set delivered=coalesce((p->>'accepted')::boolean,false)where id=(p->>'session_id')::uuid;
  return '{}';
 elsif p_action in('verify_parent','parent_status')then
  select *into s from gg_camp.sessions where id=(p->>'session_id')::uuid for update;
  if not found or s.token_hash<>p->>'token_hash' then return jsonb_build_object('error','AUTH_REQUIRED');end if;
  if s.expires_at<=now_at then return jsonb_build_object('error','TAC_EXPIRED');end if;
  if p_action='verify_parent' then
   if s.verified_at is null then
    if s.attempts>=5 then return jsonb_build_object('error','TAC_LOCKED');end if;
    if s.code_expires_at<=now_at then return jsonb_build_object('error','TAC_EXPIRED');end if;
    if s.code_hash<>p->>'code_hash'or not s.eligible or not s.delivered then
     update gg_camp.sessions set attempts=attempts+1 where id=s.id;
     return jsonb_build_object('error','TAC_INVALID');
    end if;
    update gg_camp.sessions set verified_at=now_at where id=s.id returning *into s;
   end if;
  elsif s.verified_at is null then return jsonb_build_object('error','AUTH_REQUIRED');end if;
  -- Only this verified phone's children. No input child_id or phone may widen this query.
  select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'event_id',x.event_id,'name',x.name,'checkin_at',x.checkin_at,'checkout_at',x.checkout_at,'event',to_jsonb(ev),'checkin_photo',
    (select to_jsonb(z)from(select id,path,mime from gg_camp.assets where child_id=x.id and event_id=x.event_id and kind='checkin'and x.checkin_at is not null and invalidated_at is null and expires_at>now_at order by created_at desc limit 1)z),'checkout_photo',
    (select to_jsonb(z)from(select id,path,mime from gg_camp.assets where child_id=x.id and event_id=x.event_id and kind='checkout'and x.checkout_at is not null and invalidated_at is null and expires_at>now_at order by created_at desc limit 1)z))order by ev.date desc nulls first,x.name),'[]')into v
   from gg_camp.children x join gg_camp.events ev on ev.id=x.event_id where x.parent_phone=s.phone;
  return jsonb_build_object('verified',true,'expires_at',s.expires_at,'children',v);
 end if;
 actor_value:=(p->>'actor')::uuid;
 if actor_value is null then return jsonb_build_object('error','STAFF_MFA_REQUIRED');end if;
 if p_action='staff_events' then
  select coalesce(jsonb_agg(to_jsonb(x)order by x.date desc nulls first,x.created_at desc),'[]')into v from(select id,title,date,to_char(start_time,'HH24:MI')start_time,duration_minutes,capacity,status,published,description,created_at from gg_camp.events)x;
  return jsonb_build_object('events',v);
 elsif p_action='staff_children' then
  eid:=(p->>'event_id')::uuid;
  if not exists(select 1 from gg_camp.events where id=eid)then return jsonb_build_object('error','EVENT_NOT_FOUND');end if;
  select coalesce(jsonb_agg(to_jsonb(x)||jsonb_build_object('checkin_photo',
    (select to_jsonb(z)from(select id,path,mime from gg_camp.assets where child_id=x.id and event_id=eid and kind='checkin'and x.checkin_at is not null and invalidated_at is null and expires_at>now_at order by created_at desc limit 1)z),'checkout_photo',
    (select to_jsonb(z)from(select id,path,mime from gg_camp.assets where child_id=x.id and event_id=eid and kind='checkout'and x.checkout_at is not null and invalidated_at is null and expires_at>now_at order by created_at desc limit 1)z))order by x.name),'[]')into rows_json from gg_camp.children x where event_id=eid;
  select coalesce(jsonb_agg(to_jsonb(x)order by x.created_at desc),'[]')into v from(select id,path,mime,kind,public,created_at,expires_at from gg_camp.assets where event_id=eid and kind='activity'and invalidated_at is null and expires_at>now_at)x;
  return jsonb_build_object('children',rows_json,'media',v);
 elsif p_action='save_event' then
  eid:=coalesce((p->'event'->>'id')::uuid,gen_random_uuid());
  perform 1 from gg_camp.events where id=eid for update;
  if nullif(p->'event'->>'date','')is not null and extract(dow from(p->'event'->>'date')::date)<>0 then return jsonb_build_object('error','EVENT_MUST_BE_SUNDAY');end if;
  if exists(select 1 from gg_camp.children where event_id=eid)and(p->'event'->>'capacity')::int<(select count(*)from gg_camp.children where event_id=eid)then return jsonb_build_object('error','CAPACITY_BELOW_ROSTER');end if;
  insert into gg_camp.events(id,title,date,start_time,duration_minutes,capacity,status,published,description)
   values(eid,p->'event'->>'title',nullif(p->'event'->>'date','')::date,nullif(p->'event'->>'start_time','')::time,180,(p->'event'->>'capacity')::int,p->'event'->>'status',(p->'event'->>'published')::boolean,coalesce(p->'event'->>'description',''))
   on conflict(id)do update set title=excluded.title,date=excluded.date,start_time=excluded.start_time,capacity=excluded.capacity,status=excluded.status,published=excluded.published,description=excluded.description,updated_at=now_at returning *into e;
  insert into gg_camp.audit(actor,action,target)values(actor_value,p_action,eid);
  return jsonb_build_object('event',to_jsonb(e));
 elsif p_action='save_child' then
  eid:=(p->'child'->>'event_id')::uuid;cid:=coalesce((p->'child'->>'id')::uuid,gen_random_uuid());
  select *into e from gg_camp.events where id=eid for update;
  if not found then return jsonb_build_object('error','EVENT_NOT_FOUND');end if;
  if exists(select 1 from gg_camp.children where id=cid and event_id<>eid)then return jsonb_build_object('error','CHILD_EVENT_MISMATCH');end if;
  if not exists(select 1 from gg_camp.children where id=cid)and(select count(*)from gg_camp.children where event_id=eid)>=e.capacity then return jsonb_build_object('error','CAMP_FULL');end if;
  insert into gg_camp.children(id,event_id,name,age,parent_phone,pickup_name)values(cid,eid,p->'child'->>'name',(p->'child'->>'age')::int,p->'child'->>'parent_phone',p->'child'->>'pickup_name')
   on conflict(id)do update set name=excluded.name,age=excluded.age,parent_phone=excluded.parent_phone,pickup_name=excluded.pickup_name,updated_at=now_at returning *into c;
  insert into gg_camp.audit(actor,action,target)values(actor_value,p_action,cid);
  return jsonb_build_object('child',to_jsonb(c));
 elsif p_action='attendance' then
  perform pg_advisory_xact_lock(hashtextextended(p->>'request_id',0));
  select *into r from gg_camp.requests where id=(p->>'request_id')::uuid;
  if found then
   if r.actor<>actor_value or r.payload<>p then return jsonb_build_object('error','REQUEST_REUSED');end if;
   return r.result;
  end if;
  cid:=(p->>'child_id')::uuid;eid:=(p->>'event_id')::uuid;kind_value:=p->>'kind';
  select *into c from gg_camp.children where id=cid and event_id=eid for update;
  if not found then return jsonb_build_object('error','CHILD_NOT_FOUND');end if;
  select *into e from gg_camp.events where id=eid;
  if e.status<>'active'or e.date is null or e.date<>(now_at at time zone 'Asia/Kuala_Lumpur')::date then return jsonb_build_object('error','EVENT_NOT_ACTIVE');end if;
  if kind_value='checkin' then
   if c.checkin_at is not null then return jsonb_build_object('child',to_jsonb(c),'already_recorded',true);end if;
   update gg_camp.children set checkin_at=now_at,updated_at=now_at where id=cid returning *into c;
  elsif kind_value='checkout' then
   if c.checkin_at is null then return jsonb_build_object('error','CHECKIN_REQUIRED');end if;
   if c.checkout_at is not null then return jsonb_build_object('child',to_jsonb(c),'already_recorded',true);end if;
   if coalesce((p->>'pickup_confirmed')::boolean,false)<>true or lower(trim(p->>'pickup_name'))<>lower(trim(c.pickup_name))then return jsonb_build_object('error','PICKUP_CONFIRMATION_REQUIRED');end if;
   update gg_camp.children set checkout_at=now_at,checkout_pickup_name=p->>'pickup_name',updated_at=now_at where id=cid returning *into c;
  else return jsonb_build_object('error','INVALID_INPUT');end if;
  v:=jsonb_build_object('child',to_jsonb(c));
  insert into gg_camp.requests(id,actor,payload,result)values((p->>'request_id')::uuid,actor_value,p,v);
  insert into gg_camp.audit(actor,action,target,detail)values(actor_value,kind_value,cid,jsonb_build_object('request_id',p->>'request_id'));
  return v;
 elsif p_action='correct_attendance' then
  perform pg_advisory_xact_lock(hashtextextended(p->>'request_id',0));
  select *into r from gg_camp.requests where id=(p->>'request_id')::uuid;
  if found then
   if r.actor<>actor_value or r.payload<>p then return jsonb_build_object('error','REQUEST_REUSED');end if;
   return r.result;
  end if;
  cid:=(p->>'child_id')::uuid;eid:=(p->>'event_id')::uuid;kind_value:=p->>'kind';
  if length(trim(coalesce(p->>'reason','')))not between 1 and 500 then return jsonb_build_object('error','CORRECTION_REASON_REQUIRED');end if;
  select *into c from gg_camp.children where id=cid and event_id=eid for update;
  if not found then return jsonb_build_object('error','CHILD_NOT_FOUND');end if;
  if c.checkin_at is distinct from(p->>'expected_checkin_at')::timestamptz or c.checkout_at is distinct from(p->>'expected_checkout_at')::timestamptz then return jsonb_build_object('error','CHILD_STATE_CHANGED');end if;
  if kind_value='undo_checkout' then
   if c.checkout_at is null then return jsonb_build_object('error','CHILD_STATE_CHANGED');end if;
   update gg_camp.children set checkout_at=null,checkout_pickup_name=null,updated_at=now_at where id=cid;
  elsif kind_value='undo_checkin' then
   if c.checkout_at is not null then return jsonb_build_object('error','UNDO_CHECKOUT_FIRST');end if;
   if c.checkin_at is null then return jsonb_build_object('error','CHILD_STATE_CHANGED');end if;
   update gg_camp.children set checkin_at=null,updated_at=now_at where id=cid;
  else return jsonb_build_object('error','INVALID_INPUT');end if;
  update gg_camp.uploads set revoked_at=now_at where child_id=cid and kind=case when kind_value='undo_checkout'then'checkout'else'checkin'end;
  update gg_camp.assets set invalidated_at=now_at where child_id=cid and kind=case when kind_value='undo_checkout'then'checkout'else'checkin'end;
  insert into gg_camp.audit(actor,action,target,detail)values(actor_value,kind_value,cid,jsonb_build_object('reason',p->>'reason','previous_checkin_at',c.checkin_at,'previous_checkout_at',c.checkout_at,'request_id',p->>'request_id'));
  select *into c from gg_camp.children where id=cid;
  v:=jsonb_build_object('child',to_jsonb(c));
  insert into gg_camp.requests(id,actor,payload,result)values((p->>'request_id')::uuid,actor_value,p,v);
  return v;
 elsif p_action='reserve_upload' then
  eid:=(p->>'event_id')::uuid;cid:=nullif(p->>'child_id','')::uuid;kind_value:=p->>'kind';
  if not exists(select 1 from gg_camp.events where id=eid)then return jsonb_build_object('error','EVENT_NOT_FOUND');end if;
  if kind_value in('checkin','checkout')and not exists(select 1 from gg_camp.children where id=cid and event_id=eid)then return jsonb_build_object('error','CHILD_EVENT_MISMATCH');end if;
  if kind_value in('checkin','checkout')then
   select *into c from gg_camp.children where id=cid and event_id=eid for update;
   if kind_value='checkin'and c.checkin_at is null or kind_value='checkout'and c.checkout_at is null then return jsonb_build_object('error','ATTENDANCE_REQUIRED');end if;
  end if;
  insert into gg_camp.uploads(id,path,event_id,child_id,kind,mime,bytes,actor,attendance_at)values((p->>'id')::uuid,p->>'path',eid,cid,kind_value,p->>'mime',(p->>'bytes')::int,actor_value,case when kind_value='checkin'then c.checkin_at when kind_value='checkout'then c.checkout_at else null end)returning *into u;
  return to_jsonb(u);
 elsif p_action='get_upload' then
  select *into u from gg_camp.uploads where id=(p->>'upload_id')::uuid and actor=actor_value;
  if not found or u.revoked_at is not null or u.created_at<now_at-interval '2 hours' then return jsonb_build_object('error','UPLOAD_EXPIRED');end if;
  return to_jsonb(u);
 elsif p_action='register_asset' then
  select *into u from gg_camp.uploads where id=(p->>'upload_id')::uuid and actor=actor_value;
  if not found then return jsonb_build_object('error','UPLOAD_EXPIRED');end if;
  -- Attendance and correction both lock child before upload. Revision snapshots prevent
  -- an old pending photo being attached after undo + a later fresh check-in/out.
  if u.kind in('checkin','checkout')then
   select *into c from gg_camp.children where id=u.child_id and event_id=u.event_id for update;
  end if;
  select *into u from gg_camp.uploads where id=(p->>'upload_id')::uuid and actor=actor_value for update;
  if not found or u.revoked_at is not null or u.created_at<now_at-interval '2 hours' then return jsonb_build_object('error','UPLOAD_EXPIRED');end if;
  if u.kind in('checkin','checkout')then
   if u.kind='checkin'and(c.checkin_at is null or c.checkin_at is distinct from u.attendance_at)or u.kind='checkout'and(c.checkout_at is null or c.checkout_at is distinct from u.attendance_at)then return jsonb_build_object('error','ATTENDANCE_REQUIRED');end if;
  end if;
  insert into gg_camp.assets(id,path,event_id,child_id,kind,mime,bytes)values(u.id,u.path,u.event_id,u.child_id,u.kind,u.mime,u.bytes)on conflict(id)do nothing;
  update gg_camp.uploads set registered_at=coalesce(registered_at,now_at)where id=u.id;
  select *into a from gg_camp.assets where id=u.id;
  insert into gg_camp.audit(actor,action,target)values(actor_value,p_action,u.id);
  return jsonb_build_object('asset',to_jsonb(a));
 elsif p_action='set_public' then
  select *into a from gg_camp.assets where id=(p->>'asset_id')::uuid for update;
  if not found or a.invalidated_at is not null or a.expires_at<=now_at then return jsonb_build_object('error','ASSET_NOT_FOUND');end if;
  if (p->>'public')::boolean and(a.kind<>'activity'or a.child_id is not null or coalesce((p->>'consent_confirmed')::boolean,false)<>true)then return jsonb_build_object('error','PUBLIC_CONSENT_REQUIRED');end if;
  update gg_camp.assets set public=(p->>'public')::boolean,consent_actor=case when(p->>'public')::boolean then actor_value else consent_actor end,consent_at=case when(p->>'public')::boolean then now_at else consent_at end where id=a.id returning *into a;
  insert into gg_camp.audit(actor,action,target,detail)values(actor_value,p_action,a.id,jsonb_build_object('public',a.public));
  return jsonb_build_object('asset',to_jsonb(a));
 elsif p_action='cleanup_candidates' then
  select coalesce(jsonb_agg(to_jsonb(x)),'[]')into v from(select id,path from gg_camp.assets where expires_at<=now_at limit 100)x;
  return jsonb_build_object('assets',v);
 elsif p_action='cleanup_done' then
  delete from gg_camp.assets where id=(p->>'asset_id')::uuid and expires_at<=now_at;
  delete from gg_camp.uploads where id=(p->>'asset_id')::uuid and registered_at is not null;
  return '{}';
 end if;
 return jsonb_build_object('error','INVALID_ACTION');
end $$;
revoke all on function public.gg_camp_service(text,jsonb)from public,anon,authenticated;
grant execute on function public.gg_camp_service(text,jsonb)to service_role;

-- All media are private; only the checked Edge Function returns short-lived signed URLs.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('gg-camp-media','gg-camp-media',false,52428800,array['image/jpeg','image/png','image/webp','video/mp4','video/webm'])
 on conflict(id)do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
commit;
