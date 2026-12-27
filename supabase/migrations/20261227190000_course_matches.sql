begin;
set local lock_timeout = '5s';

-- NULL retains legacy offers. An explicit empty selection retires all offers.
alter table public.tutor_profiles add column if not exists course_codes text[]
  check (cardinality(course_codes) <= 24 and coalesce(array_ndims(course_codes),1)=1);
alter table public.help_requests add column if not exists course_code text;
grant select(course_codes),insert(course_codes),update(course_codes)
  on public.tutor_profiles to authenticated;

-- A current decision is keyed to a tutor and course, independent of claims.
create table if not exists public.course_reviews (
  tutor_id uuid not null references public.tutor_profiles(id) on delete cascade,
  course_code text not null check (course_code ~ '^[A-Z]{3,5} [0-9]{3}$'),
  status text not null check (status in ('pending','verified','rejected','revoked')),
  decided_at timestamptz,
  check (status='pending' or decided_at is not null),
  primary key(tutor_id,course_code)
);
alter table public.course_reviews enable row level security;
revoke all on public.course_reviews from public, anon, authenticated;
grant select, insert, update on public.course_reviews to service_role;

-- Reuse Phase 0 eligibility. Do not include historical transcript badges.
create or replace view public.course_tutors with (security_barrier=true) as
select c.id, c.name, c.bio, c.availability,
       case when t.course_codes is null then c.subjects end as legacy,
       t.course_codes,
       array(select r.course_code from public.course_reviews r
             where r.tutor_id=c.id and r.status='verified'
               and r.course_code=any(t.course_codes)) as verified_codes
from public.tutor_catalog c join public.tutor_profiles t using(id);
revoke all on public.course_tutors from public, anon, authenticated;
grant select on public.course_tutors to service_role;
notify pgrst, 'reload schema';
commit;
