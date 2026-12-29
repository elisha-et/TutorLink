begin;
set local lock_timeout = '5s';

-- Keep schedules and reservations in place. A legacy writer may change
-- weekly hours but cannot silently discard the effective dates or breaks.
create or replace function public.save_hours(actor uuid, expected integer, schedule jsonb)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(actor::text,31));
  if expected=0 then
    insert into tutor_hours values(actor,schedule,1) on conflict do nothing;
  else
    update tutor_hours set hours=hours || schedule, revision=revision+1 where tutor=actor and revision=expected;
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
      -- Missing bounds on existing schedules mean unrestricted recurrence.
      and first_day+i >= coalesce((hours->>'starts_on')::date,'-infinity'::date)
      and first_day+i <= coalesce((hours->>'ends_on')::date,'infinity'::date)
      -- A break always wins, even if a custom day would otherwise open.
      and not exists (
        select from jsonb_array_elements(coalesce(hours->'breaks','[]'::jsonb)) as pause
        where first_day+i between (pause->>0)::date and (pause->>1)::date
      )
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

revoke all on function public.save_hours(uuid,integer,jsonb),
  public.open_periods(uuid,date,integer,integer,uuid) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
