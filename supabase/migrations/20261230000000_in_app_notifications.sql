begin;
set local lock_timeout = '5s';

create table public.request_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient uuid not null references public.profiles(id) on delete cascade,
  audience text not null check (audience in ('student','tutor')),
  request_id uuid not null references public.help_requests(id) on delete cascade,
  revision int not null,
  kind text not null check (kind in ('requested','accepted','confirmed','declined','closed',
    'cancelled','proposed','approved','rejected','withdrawn','day','hour')),
  session_at timestamptz,
  visible_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz,
  read_at timestamptz,
  dismissed_at timestamptz,
  unique(request_id,revision,kind,recipient,audience)
);
alter table public.request_notifications enable row level security;
revoke all on public.request_notifications from public,anon,authenticated,service_role;
create index inbox_recent on public.request_notifications(recipient,visible_at desc,id desc);

-- A proposal removal alone can't distinguish rejection from withdrawal. Pass the
-- validated operation only during the existing RPC's update. Fail on schema drift.
do $patch$
declare
  original text := pg_get_functiondef('public.session_action(uuid,text,jsonb)'::regprocedure);
  target text := 'update help_requests set booking=b,status=st where id=req.id;';
begin
  if position(target in original)=0 or position('tutorlink.session_op' in original)>0 then
    raise exception 'Review session_action before applying';
  end if;
  execute replace(original,target,
    'perform set_config(''tutorlink.session_op'',op,true); ' || target ||
    ' perform set_config(''tutorlink.session_op'','''',true);');
end $patch$;

-- Future rows become visible on the next inbox read. Never backfill an elapsed
-- threshold or issue a duplicate reminder while a proposal is outstanding.
create function public.plan_session_alerts(r public.help_requests)
returns void language sql set search_path='' as $$
  insert into public.request_notifications
    (recipient,audience,request_id,revision,kind,session_at,visible_at,expires_at)
  select person,side,r.id,(r.booking->>'revision')::int,alert,slot,slot-lead_time,slot-cutoff
  from (values (r.student_id,'student'),(r.tutor_id,'tutor')) a(person,side)
  cross join (values ('day',interval '24 hours',interval '1 hour'),
                     ('hour',interval '1 hour',interval '0')) b(alert,lead_time,cutoff)
  cross join (select (r.booking->>'start')::timestamptz slot) s
  where r.status='accepted' and r.student_id<>r.tutor_id and slot-lead_time>=statement_timestamp()
  on conflict do nothing;
$$;
revoke all on function public.plan_session_alerts(public.help_requests) from public,anon,authenticated,service_role;

create function public.queue_request_alert() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  event text;
  sender text;
  slot timestamptz := (new.booking->>'start')::timestamptz;
  changed boolean := tg_op='INSERT' or new.status is distinct from old.status or
    (new.booking->'start',new.booking->'minutes') is distinct from (old.booking->'start',old.booking->'minutes');
begin
  if new.student_id=new.tutor_id then return new; end if;
  if changed then
    delete from public.request_notifications where request_id=new.id and kind in ('day','hour');
    if new.status='accepted' and slot is not null then perform public.plan_session_alerts(new); end if;
  end if;
  if tg_op='INSERT' then
    if new.status<>'pending' then return new; end if;
    event:='requested'; sender:='student';
  elsif new.status='closed' and old.status<>'closed' then
    event:=case when slot is null then 'closed' else 'cancelled' end;
    sender:=coalesce(new.booking->>'cancelled_by','student');
  elsif new.status='declined' and old.status='pending' then
    event:='declined'; sender:='tutor';
  elsif new.booking ? 'proposal' and not (old.booking ? 'proposal') then
    event:='proposed'; sender:=new.booking#>>'{proposal,by}';
    slot:=(new.booking#>>'{proposal,start}')::timestamptz;
  elsif old.booking ? 'proposal' and not (new.booking ? 'proposal') then
    if changed and new.status='accepted' then event:='approved';
    elsif current_setting('tutorlink.session_op',true)='reject' then event:='rejected';
    elsif current_setting('tutorlink.session_op',true)='withdraw' then event:='withdrawn';
    else return new; end if;
    if event<>'approved' then slot:=(old.booking#>>'{proposal,start}')::timestamptz; end if;
    sender:=case when event='withdrawn' then old.booking#>>'{proposal,by}'
      when old.booking#>>'{proposal,by}'='student' then 'tutor' else 'student' end;
  elsif new.status='accepted' and old.status='pending' then
    event:=case when slot is null then 'accepted' else 'confirmed' end; sender:='tutor';
  else return new; end if;

  insert into public.request_notifications(recipient,audience,request_id,revision,kind,session_at)
  values(case when sender='student' then new.tutor_id else new.student_id end,
         case when sender='student' then 'tutor' else 'student' end,
         new.id,coalesce((new.booking->>'revision')::int,0),event,slot)
  on conflict do nothing;
  return new;
end $$;
revoke all on function public.queue_request_alert() from public,anon,authenticated,service_role;
create trigger queue_request_alert after insert or update of status,booking on public.help_requests
for each row execute function public.queue_request_alert();

-- Schedule only future thresholds for existing bookings. No historical events.
do $$ declare r public.help_requests;
begin
  for r in select * from public.help_requests where status='accepted' and booking is not null
    and (booking->>'start')::timestamptz>now() loop
    perform public.plan_session_alerts(r);
  end loop;
end $$;

-- A trusted API derives actor from the verified session. Check both ownership
-- and current role membership even for mutations on previously loaded IDs.
create function public.notification_inbox(actor uuid, action text, ids uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  owned text[];
  result jsonb;
  stamp timestamptz := statement_timestamp();
begin
  select case when cardinality(roles)>0 then roles else array[role] end into owned
    from public.profiles where id=actor;
  if owned is null then return '[]'; end if;
  if action in ('read','dismiss') and cardinality(ids) between 1 and 100 then
    update public.request_notifications n
    set read_at=coalesce(read_at,stamp), dismissed_at=case when action='dismiss' then stamp end
    from public.help_requests r
    where n.recipient=actor and n.audience=any(owned) and n.id=any(ids)
      and n.request_id=r.id and actor=case when n.audience='student' then r.student_id else r.tutor_id end
      and n.dismissed_at is null and n.visible_at<=stamp and (n.expires_at is null or n.expires_at>stamp);
    if not found and action='read' then return '{"missing":true}'::jsonb; end if;
  elsif action='list' then
    delete from public.request_notifications where recipient=actor and visible_at<stamp-interval '90 days';
  else raise exception 'Invalid inbox action'; end if;

  select coalesce(jsonb_agg(page order by page.visible_at desc,page.id desc),'[]') into result from (
    select n.id,n.audience as role,n.kind,n.request_id,n.visible_at,n.session_at,n.read_at,
      case when r.course_code ~ '^[A-Z]{2,6} [0-9]{3}[A-Z]?$' then r.course_code end as course
    from public.request_notifications n join public.help_requests r on r.id=n.request_id
    where n.recipient=actor and n.audience=any(owned)
      and actor=case when n.audience='student' then r.student_id else r.tutor_id end
      and n.dismissed_at is null and n.visible_at between stamp-interval '90 days' and stamp
      and (n.expires_at is null or (n.expires_at>stamp and r.status='accepted'
        and n.session_at=(r.booking->>'start')::timestamptz))
    order by n.visible_at desc,n.id desc limit 100
  ) page;
  return result;
end $$;
revoke all on function public.notification_inbox(uuid,text,uuid[]) from public,anon,authenticated;
grant execute on function public.notification_inbox(uuid,text,uuid[]) to service_role;
notify pgrst, 'reload schema';
commit;
