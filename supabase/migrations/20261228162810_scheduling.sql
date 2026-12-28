begin;
set local lock_timeout = '5s';

-- A null booking identifies a pre-calendar conversation. Never infer time from text.
alter table public.help_requests add column if not exists booking jsonb;
create table if not exists public.tutor_hours (
  tutor uuid primary key references public.profiles(id) on delete cascade,
  hours jsonb not null,
  revision integer not null
);
-- A unique UTC half-hour per person protects both roles, even across tutors.
create table if not exists public.busy_periods (
  person uuid references public.profiles(id) on delete cascade,
  starts timestamptz not null,
  request_id uuid not null references public.help_requests(id) on delete cascade,
  primary key(person, starts)
);
create index if not exists busy_request on public.busy_periods(request_id);
alter table public.tutor_hours enable row level security;
alter table public.busy_periods enable row level security;
revoke all on public.tutor_hours, public.busy_periods from public, anon, authenticated;
grant select,insert,update on public.tutor_hours to service_role;
grant select,insert,delete on public.busy_periods to service_role;

create or replace function public.save_hours(actor uuid, expected integer, schedule jsonb)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(actor::text,31));
  if expected=0 then
    insert into tutor_hours values(actor,schedule,1) on conflict do nothing;
  else
    update tutor_hours set hours=schedule, revision=revision+1 where tutor=actor and revision=expected;
  end if;
  return found;
end $$;

-- Weekly and date ranges are minutes from local midnight, exclusive end.
-- Skip nonexistent and ambiguous wall times, including transitions mid-session.
create or replace function public.open_periods(who uuid, first_day date, days integer, duration integer, ignore_id uuid default null)
returns table(slot timestamptz) language sql stable security invoker set search_path=public,pg_temp as $$
  with calendar as (
    select first_day+i as d, hours from tutor_hours
    cross join generate_series(0,least(days,62)-1) i
    where tutor=who and duration in (30,60)
  ), ranges as (
    select d, span from calendar
    cross join lateral jsonb_array_elements(coalesce(hours->'dates'->to_char(d,'YYYY-MM-DD'),
      hours->'week'->(extract(isodow from d)::int-1))) span
  ), candidates as (
    select d + m * interval '1 minute' as wall, duration * interval '1 minute' as length
    from ranges cross join lateral generate_series((span->>0)::int,(span->>1)::int-duration,30) m
    where d between (now() at time zone 'America/New_York')::date and (now() at time zone 'America/New_York')::date+60
  ), times as (
    select *, wall at time zone 'America/New_York' as instant from candidates
  )
  select instant from times
  where instant>clock_timestamp()
    and instant at time zone 'America/New_York'=wall
    and (instant-interval '1 hour') at time zone 'America/New_York'<>wall
    and (instant+length) at time zone 'America/New_York'=wall+length
    and not exists(select from busy_periods b where b.person=who
      and b.starts>=instant and b.starts<instant+length and b.request_id is distinct from ignore_id)
  order by instant
$$;

create or replace function public.find_times(ids uuid[], day date, days integer, duration integer, minute_of_day integer default null)
returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
  select coalesce(jsonb_object_agg(id,times),'{}'::jsonb) from (
    select id,jsonb_agg(slot order by slot) times from unnest(ids) id
    cross join lateral open_periods(id,day,days,duration) t
    where minute_of_day is null or (slot at time zone 'America/New_York')::time=time '00:00'+minute_of_day*interval '1 minute'
    group by id
  ) available
$$;

-- Block stale pre-calendar writers from confirming or closing timed rows.
create or replace function public.guard_session() returns trigger language plpgsql set search_path='' as $$
begin
  if old.booking is not null and (new.booking is null or new.booking=old.booking) then
    raise exception 'Reload this session';
  end if;
  return new;
end $$;
create or replace trigger guard_session before update of status,booking on public.help_requests
  for each row execute function public.guard_session();

create or replace function public.session_action(actor uuid, op text, payload jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  req help_requests%rowtype;
  b jsonb;
  candidate jsonb;
  side text;
  moment timestamptz;
  minutes integer;
  st text;
  confirm boolean:=false;
  day date;
begin
  if op='request' then
    req.tutor_id:=(payload->>'tutor_id')::uuid;
    req.student_id:=actor;
    req.status:='pending';
    b:=jsonb_build_object('revision',1);
  else
    select * into req from help_requests where id=(payload->>'id')::uuid for update;
    if not found or req.booking is null or actor not in (req.student_id,req.tutor_id) then
      return '"forbidden"';
    end if;
    b:=req.booking;
    if (b->>'revision')::int is distinct from (payload->>'revision')::int or req.status not in ('pending','accepted')
      then return '"stale"'; end if;
    b:=jsonb_set(b,'{revision}',to_jsonb((b->>'revision')::int+1));
  end if;
  if actor is null or req.student_id=req.tutor_id then return '"forbidden"'; end if;
  side:=case when actor=req.tutor_id then 'tutor' else 'student' end;
  st:=req.status;
  perform pg_advisory_xact_lock(hashtextextended(least(req.student_id,req.tutor_id)::text,31));
  perform pg_advisory_xact_lock(hashtextextended(greatest(req.student_id,req.tutor_id)::text,31));
  if op='cancel' then
    if st='accepted' and (b->>'start')::timestamptz<=clock_timestamp() then return '"past"'; end if;
    st:='closed';
    b:=(b-'proposal')||jsonb_build_object('cancelled_by',side);
    delete from busy_periods where request_id=req.id;
  elsif op='decline' and side='tutor' and st='pending' then
    st:='declined';
    b:=b-'proposal';
  elsif op='reject' and b?'proposal' and b->'proposal'->>'by'<>side then
    b:=b-'proposal';
  elsif op='withdraw' and b->'proposal'->>'by'=side then
    b:=b-'proposal';
  else
    if op<>'request' and (b->>'start')::timestamptz<=clock_timestamp() then return '"past"'; end if;
    if op='accept' and st='pending' and side='tutor' and not b?'proposal' then
      candidate:=b;
      confirm:=true;
    elsif op='approve' and b?'proposal' and b->'proposal'->>'by'<>side then
      candidate:=b->'proposal';
      confirm:=true;
    elsif op='request' or (op='propose' and not b?'proposal') then
      candidate:=payload;
    else return '"forbidden"';
    end if;
    moment:=(candidate->>'start')::timestamptz;
    minutes:=(candidate->>'minutes')::int;
    day:=(moment at time zone 'America/New_York')::date;
    if op='propose' and moment=(b->>'start')::timestamptz and minutes=(b->>'minutes')::int then return '"same"'; end if;
    if not exists(select from open_periods(req.tutor_id,day,1,minutes,req.id) where slot=moment)
      then return '"unavailable"'; end if;
    if (side='student' or confirm) and exists(select from busy_periods where person=req.student_id
        and starts>=moment and starts<moment+minutes*interval '1 minute' and request_id is distinct from req.id)
      then return '"conflict"'; end if;
    candidate:=jsonb_build_object('start',moment,'minutes',minutes);
    if op='propose' then
      b:=b||jsonb_build_object('proposal',candidate||jsonb_build_object('by',side));
    else
      b:=(b-'proposal')||candidate;
    end if;
    if confirm then
      st:='accepted';
      delete from busy_periods where request_id=req.id;
      insert into busy_periods(person,starts,request_id)
        select person,moment+m*interval '1 minute',req.id
        from unnest(array[req.student_id,req.tutor_id]) person cross join generate_series(0,minutes-1,30) m;
    end if;
  end if;
  if op='request' then
    if exists(select from help_requests where student_id=actor and tutor_id=req.tutor_id
      and status='pending' and (booking->>'start')::timestamptz=moment) then return '"duplicate"'; end if;
    insert into help_requests(student_id,tutor_id,subject,course_code,description,status,booking)
      values(actor,req.tutor_id,payload->>'subject',payload->>'course_code',payload->>'description',st,b)
      returning id into req.id;
  else
    update help_requests set booking=b,status=st where id=req.id;
  end if;
  return jsonb_build_object('id',req.id,'status',st,'booking',b);
exception when unique_violation then return '"conflict"';
end $$;

revoke all on function public.guard_session(),public.save_hours(uuid,integer,jsonb),public.open_periods(uuid,date,integer,integer,uuid),
  public.find_times(uuid[],date,integer,integer,integer),public.session_action(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.save_hours(uuid,integer,jsonb),public.open_periods(uuid,date,integer,integer,uuid),
  public.find_times(uuid[],date,integer,integer,integer),public.session_action(uuid,text,jsonb) to service_role;
create or replace view public.request_photos with (security_barrier=true) as
select r.id as request_id, r.tutor_id, p.jpeg from public.help_requests r
join public.profile_photos p on p.owner_id=r.student_id and p.audience='student'
where r.status in ('pending','accepted') and (r.booking is null or
  (r.booking->>'start')::timestamptz + case when r.status='accepted' then
  (r.booking->>'minutes')::int*interval '1 minute' else interval '0' end > now());
revoke all on public.request_photos from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
