begin;
set local lock_timeout = '5s';

-- One outcome per immutable, ended booking. Participants and the single course
-- always come from the booking. The caller cannot supply them or a final status.
create table public.session_outcomes (
  request_id uuid primary key references public.help_requests(id) on delete cascade,
  round_no integer not null default 1 check (round_no between 1 and 2),
  student_answer boolean,
  tutor_answer boolean,
  previous_student boolean,
  previous_tutor boolean,
  stars smallint check (stars between 1 and 5),
  check (stars is null or (student_answer is true and tutor_answer is true)),
  constraint attendance_pair check (round_no=2 or student_answer is null or tutor_answer is null or student_answer=tutor_answer)
);
alter table public.session_outcomes enable row level security;
revoke all on public.session_outcomes from public,anon,authenticated,service_role;

alter table public.request_notifications drop constraint request_notifications_kind_check;
alter table public.request_notifications add constraint request_notifications_kind_check
  check (kind in ('requested','accepted','confirmed','declined','closed','cancelled','proposed',
    'approved','rejected','withdrawn','day','hour','attendance','reconfirm','review'));

-- Schedule a single private prompt per person. Pending proposals never change
-- the original end time. Cancellation and actual time changes remove old prompts.
create function public.plan_attendance() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  slot timestamptz := (new.booking->>'start')::timestamptz;
begin
  if tg_op='UPDATE' and old.status=new.status and
    (new.booking->'start',new.booking->'minutes') is not distinct from
    (old.booking->'start',old.booking->'minutes') then return new; end if;
  delete from public.request_notifications where request_id=new.id and kind='attendance';
  if new.status='accepted' and slot is not null and new.student_id<>new.tutor_id then
    insert into public.request_notifications(recipient,audience,request_id,revision,kind,session_at,visible_at)
    select person,side,new.id,0,'attendance',slot,slot+(new.booking->>'minutes')::int*interval '1 minute'
    from (values(new.student_id,'student'),(new.tutor_id,'tutor')) v(person,side)
    on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function public.plan_attendance() from public,anon,authenticated,service_role;
create trigger plan_attendance after insert or update of status,booking on public.help_requests
for each row execute function public.plan_attendance();

-- Already-ended sessions stay accessible without a flood of retrospective alerts.
insert into public.request_notifications(recipient,audience,request_id,revision,kind,session_at,visible_at)
select person,side,h.id,0,'attendance',slot,finish
from public.help_requests h
cross join lateral (values(h.student_id,'student'),(h.tutor_id,'tutor')) v(person,side)
cross join lateral (select (h.booking->>'start')::timestamptz slot) s
cross join lateral (select slot+(h.booking->>'minutes')::int*interval '1 minute' finish) e
where h.status='accepted' and h.student_id<>h.tutor_id and finish>now()
on conflict do nothing;

-- Bulk read. Only the caller's own answers and student rating
-- leave the database. Return no outcome until the authoritative end time.
create function public.outcome_state(actor uuid, ids uuid[])
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_object_agg(h.id,jsonb_build_object(
    'status',case when o.student_answer is true and o.tutor_answer is true then 'completed'
                  when o.student_answer is false and o.tutor_answer is false then 'missed'
                  when o.round_no>2 or o.student_answer<>o.tutor_answer then 'unresolved'
                  when o.round_no=2 then 'disputed' else 'awaiting' end,
    'round',coalesce(o.round_no,1),
    'answer',case when actor=h.student_id then o.student_answer else o.tutor_answer end,
    'previous',case when actor=h.student_id then o.previous_student else o.previous_tutor end,
    'stars',case when actor=h.student_id then o.stars end,
    'can_rate',actor=h.student_id and h.course_code is not null and
       o.student_answer is true and o.tutor_answer is true and o.stars is null
  )),'{}'::jsonb)
  from public.help_requests h join public.profiles p on p.id=actor
  left join public.session_outcomes o on o.request_id=h.id
  where h.id=any(ids) and h.status='accepted' and h.student_id<>h.tutor_id
    and actor in (h.student_id,h.tutor_id)
    and (case when actor=h.student_id then 'student' else 'tutor' end)
      =any(case when cardinality(p.roles)>0 then p.roles else array[p.role] end)
    and (h.booking->>'start')::timestamptz+(h.booking->>'minutes')::int*interval '1 minute'<=statement_timestamp()
$$;

create function public.outcome_action(actor uuid, target uuid, op text, expected integer, choice integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  h public.help_requests;
  o public.session_outcomes;
  side text;
  answer boolean;
  slot timestamptz;
begin
  select * into h from public.help_requests where id=target for update;
  if not found or actor is null or actor not in (h.student_id,h.tutor_id) or h.student_id=h.tutor_id
    then return '"forbidden"'; end if;
  side:=case when actor=h.student_id then 'student' else 'tutor' end;
  if not exists(select from public.profiles p where p.id=actor and side=any(
      case when cardinality(p.roles)>0 then p.roles else array[p.role] end))
    then return '"forbidden"'; end if;
  slot:=(h.booking->>'start')::timestamptz;
  if h.status is distinct from 'accepted' or slot is null or
     (h.booking->>'minutes')::int is null or (h.booking->>'minutes')::int not in (30,60) or
     slot+(h.booking->>'minutes')::int*interval '1 minute'>statement_timestamp()
    then return '"ineligible"'; end if;
  select * into o from public.session_outcomes where request_id=target;
  if not found then
    o.request_id:=target; o.round_no:=1;
  end if;
  -- A second mismatch is terminal. Older preview rows beyond round two
  -- already disagreed twice. Preserve any previously agreed result.
  if o.student_answer<>o.tutor_answer or (o.round_no>2 and
     (o.student_answer is null or o.tutor_answer is null)) then return '"unresolved"'; end if;
  if expected is distinct from o.round_no then return '"stale"'; end if;
  if choice is null then return '"invalid"'; end if;
  if op='rate' and choice between 1 and 5 then
    if side<>'student' then return '"forbidden"'; end if;
    if h.course_code is null or o.student_answer is not true or o.tutor_answer is not true
      or o.stars is not null then return '"ineligible"'; end if;
    o.stars:=choice;
    delete from public.request_notifications where request_id=target and kind='review';
  elsif op='report' and choice in (0,1) then
    answer:=choice=1;
    if side='student' then
      if o.student_answer is not null then return '"stale"'; end if;
      o.student_answer:=answer;
    else
      if o.tutor_answer is not null then return '"stale"'; end if;
      o.tutor_answer:=answer;
    end if;
    delete from public.request_notifications where request_id=target and recipient=actor
      and kind in ('attendance','reconfirm');
    if o.student_answer<>o.tutor_answer then
      if o.round_no=1 then
        o.previous_student:=o.student_answer; o.previous_tutor:=o.tutor_answer;
        o.student_answer:=null; o.tutor_answer:=null;
        o.round_no:=2;
        insert into public.request_notifications(recipient,audience,request_id,revision,kind,session_at)
        select person,role_name,target,0,'reconfirm',slot
        from (values(h.student_id,'student'),(h.tutor_id,'tutor')) v(person,role_name)
        on conflict do nothing;
      else
        -- Keep both final answers privately. No third round or new alert.
        update public.request_notifications set dismissed_at=statement_timestamp()
          where request_id=target and kind in ('attendance','reconfirm','review') and dismissed_at is null;
      end if;
    elsif o.student_answer and o.tutor_answer and h.course_code is not null then
      insert into public.request_notifications(recipient,audience,request_id,revision,kind,session_at)
        values(h.student_id,'student',target,0,'review',slot) on conflict do nothing;
    end if;
  else return '"invalid"'; end if;

  insert into public.session_outcomes select o.*
  on conflict(request_id) do update set round_no=o.round_no,student_answer=o.student_answer,
    tutor_answer=o.tutor_answer,previous_student=o.previous_student,previous_tutor=o.previous_tutor,
    stars=o.stars;
  return public.outcome_state(actor,array[target])->(target::text);
end $$;

-- Aggregate actual reviews at both levels. No individual or missed-session
-- details are included. Unrated averages are null.
create function public.tutor_ratings(tutors uuid[])
returns jsonb language sql stable security definer set search_path='' as $$
  with totals as (
    select h.tutor_id,h.course_code,grouping(h.course_code) as overall,
      jsonb_build_object('completed',count(*),'count',count(o.stars),'average',round(avg(o.stars),2)) as stats
    from public.session_outcomes o join public.help_requests h on h.id=o.request_id
    where h.tutor_id=any(tutors) and h.student_id<>h.tutor_id and h.status='accepted'
      and o.student_answer is true and o.tutor_answer is true
      and (h.booking->>'start')::timestamptz+(h.booking->>'minutes')::int*interval '1 minute'<=statement_timestamp()
    group by grouping sets ((h.tutor_id,h.course_code),(h.tutor_id))
  ), summaries as (
    select tutor_id,jsonb_object_agg(case when overall=1 then 'overall' else course_code end,stats) as ratings
    from totals where course_code is not null or overall=1 group by tutor_id
  ) select coalesce(jsonb_object_agg(tutor_id,ratings),'{}'::jsonb) from summaries
$$;

revoke all on function public.outcome_state(uuid,uuid[]),public.outcome_action(uuid,uuid,text,integer,integer),
  public.tutor_ratings(uuid[]) from public,anon,authenticated;
grant execute on function public.outcome_state(uuid,uuid[]),public.outcome_action(uuid,uuid,text,integer,integer),
  public.tutor_ratings(uuid[]) to service_role;
notify pgrst,'reload schema';
commit;
