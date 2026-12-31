begin;
set local lock_timeout = '5s';

-- Private snapshot, no documents, exact marks, names or contact details.
create table public.course_evidence (
 tutor_id uuid primary key references public.tutor_profiles(id) on delete cascade,
 identity_key bytea,
 revision integer not null default 0 check (revision>=0),
 eligible jsonb not null default '{}' check(jsonb_typeof(eligible)='object'),
 published text[] not null default '{}',
 window_start timestamptz not null default now(),
 attempts integer not null default 0
);
alter table public.course_evidence enable row level security;
revoke all on public.course_evidence from public, anon, authenticated, service_role;

-- Only the API supplies checked results. Serialize retries and visibility changes.
create function public.evidence_action(actor uuid, operation text, expected integer default null,
 binding text default null, passed text[] default '{}', failed text[] default '{}',
 method text default 'local') returns jsonb language plpgsql security definer set search_path='' as $$
declare
 e public.course_evidence;
 offered text[];
 full_name text;
 account text;
 fingerprint bytea;
 code text;
begin
 select t.course_codes,p.name,lower(u.email) into offered,full_name,account
 from public.tutor_profiles t join public.profiles p on t.id=p.id join auth.users u on u.id=t.id
 where t.id=actor and u.email_confirmed_at is not null
 and u.email ~* '^[^@[:space:]]+@bison[.]howard[.]edu$'
 and (case when coalesce(cardinality(p.roles),0)=0 then p.role='tutor' else 'tutor'=any(p.roles) end)
 for share of t,p;
 if not found or nullif(trim(full_name),'') is null then return '"denied"'; end if;
 fingerprint:=sha256(convert_to(jsonb_build_array(actor,full_name,account)::text,'UTF8'));
 if operation='reserve' then
   insert into public.course_evidence(tutor_id) values(actor) on conflict do nothing;
 end if;
 select * into e from public.course_evidence where tutor_id=actor for update;
 if operation='reserve' then
   if e.window_start<=now()-interval '1 hour' then e.window_start:=now(); e.attempts:=0; end if;
   if e.attempts>=10 then return '"limit"'; end if;
   update public.course_evidence set attempts=e.attempts+1,window_start=e.window_start where tutor_id=actor;
   return jsonb_build_object('revision',e.revision,'binding',encode(fingerprint,'hex'),'name',full_name,'email',account);
 end if;
 if e.identity_key is distinct from fingerprint then e.eligible:='{}'; e.published:='{}'; end if;
 if operation in ('apply','publish') then
   if e.tutor_id is null or expected is distinct from e.revision then return '"stale"'; end if;
   if passed is null or failed is null or cardinality(passed)+cardinality(failed)>180
     or passed && failed or exists(select from unnest(passed||failed) x where x is null or x !~ '^[A-Z]{3,5} [0-9]{3}$')
     then return '"invalid"'; end if;
   if operation='apply' then
     if binding is distinct from encode(fingerprint,'hex') or method not in ('local','assisted')
       or cardinality(passed)+cardinality(failed)=0 then return '"invalid"'; end if;
     e.eligible:=e.eligible-failed;
     foreach code in array passed loop
       e.eligible:=e.eligible||jsonb_build_object(code,jsonb_build_object('checked',current_date,'method',method,'policy','2025-26-v1'));
     end loop;
   else
     if not passed <@ coalesce(offered,'{}') or not (e.eligible ?& passed)
        or cardinality(passed)>24 then return '"invalid"'; end if;
     e.published:=passed;
   end if;
   e.revision:=e.revision+1;
   e.published:=array(select distinct x from unnest(e.published) x where e.eligible ? x and x=any(offered));
   update public.course_evidence set identity_key=fingerprint,revision=e.revision,
      eligible=e.eligible,published=e.published where tutor_id=actor;
 elsif operation<>'read' then return '"invalid"';
 end if;
 return jsonb_build_object('revision',coalesce(e.revision,0),
   'eligible',array(select jsonb_object_keys(e.eligible) order by 1),
   'published',array(select x from unnest(e.published) x where x=any(offered) order by 1),
   'offered',coalesce(offered,'{}'));
end $$;
revoke all on function public.evidence_action(uuid,text,integer,text,text[],text[],text) from public,anon,authenticated;
grant execute on function public.evidence_action(uuid,text,integer,text,text[],text[],text) to service_role;

-- Older decisions remain private and intact. Never use them to infer new badges.
create or replace view public.course_tutors with (security_barrier=true) as
select c.id,c.name,c.bio,c.availability,
       case when t.course_codes is null then c.subjects end as legacy,t.course_codes,
       array(select x from unnest(e.published) x where x=any(t.course_codes) and e.eligible ? x) as verified_codes
from public.tutor_catalog c join public.tutor_profiles t using(id)
join auth.users u on u.id=c.id
left join public.course_evidence e on e.tutor_id=c.id and
 e.identity_key=sha256(convert_to(jsonb_build_array(c.id,c.name,lower(u.email))::text,'UTF8'));
revoke all on public.course_tutors from public,anon,authenticated;
grant select on public.course_tutors to service_role;
notify pgrst,'reload schema';
commit;
