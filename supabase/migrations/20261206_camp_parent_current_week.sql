begin;
do $patch$
declare src text; changed text;
begin
 src:=pg_get_functiondef('public.gg_camp_service(text,jsonb)'::regprocedure);
 if position('where x.parent_phone=s.phone and ev.published and ev.date>=' in src)>0 and position('where x.parent_phone=p->>''phone'' and ev.published and ev.date>=' in src)>0 then return;end if;
 if md5(src)<>'c3204010f8203b845c050322e56e969e' then raise exception 'Camp function changed; review before applying'; end if;
 changed:=replace(replace(src,$old1$select exists(select 1 from gg_camp.children where parent_phone=p->>'phone')into is_eligible;$old1$,$new1$select exists(select 1 from gg_camp.children x join gg_camp.events ev on ev.id=x.event_id where x.parent_phone=p->>'phone' and ev.published and ev.date>=date_trunc('week',now_at at time zone 'Asia/Kuala_Lumpur')::date and ev.date<date_trunc('week',now_at at time zone 'Asia/Kuala_Lumpur')::date+7)into is_eligible;$new1$),$old2$where x.parent_phone=s.phone;$old2$,$new2$where x.parent_phone=s.phone and ev.published and ev.date>=date_trunc('week',now_at at time zone 'Asia/Kuala_Lumpur')::date and ev.date<date_trunc('week',now_at at time zone 'Asia/Kuala_Lumpur')::date+7;$new2$);
 if changed=src or position($new1$select exists(select 1 from gg_camp.children x join gg_camp.events ev on ev.id=x.event_id where x.parent_phone=p->>'phone' and ev.published and ev.date>=date_trunc('week',now_at at time zone 'Asia/Kuala_Lumpur')::date and ev.date<date_trunc('week',now_at at time zone 'Asia/Kuala_Lumpur')::date+7)into is_eligible;$new1$ in changed)=0 or position($new2$where x.parent_phone=s.phone and ev.published and ev.date>=date_trunc('week',now_at at time zone 'Asia/Kuala_Lumpur')::date and ev.date<date_trunc('week',now_at at time zone 'Asia/Kuala_Lumpur')::date+7;$new2$ in changed)=0 then raise exception 'Camp patch did not match';end if;
 execute changed;
end $patch$;
commit;
select position('ev.published and ev.date>=' in pg_get_functiondef('public.gg_camp_service(text,jsonb)'::regprocedure))>0 as current_week_guard_installed;
