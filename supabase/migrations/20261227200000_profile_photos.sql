begin;
set local lock_timeout = '5s';

-- Only small normalized thumbnails. A single row per audience allows atomic
-- replacement and immediate revocation without distributing object URLs.
create table if not exists public.profile_photos (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  audience text not null check (audience in ('student','tutor')),
  jpeg text not null check (length(jpeg) between 4 and 131072),
  shared_at timestamptz not null default now(),
  primary key (owner_id, audience)
);
alter table public.profile_photos enable row level security;
revoke all on public.profile_photos from public, anon, authenticated;
grant select, insert, update, delete on public.profile_photos to service_role;

create or replace view public.directory_photos with (security_barrier=true) as
select p.owner_id, p.jpeg from public.profile_photos p
join public.course_tutors t on t.id=p.owner_id where p.audience='tutor';

create or replace view public.request_photos with (security_barrier=true) as
select r.id as request_id, r.tutor_id, p.jpeg from public.help_requests r
join public.profile_photos p on p.owner_id=r.student_id and p.audience='student'
where r.status in ('pending','accepted');

revoke all on public.directory_photos,public.request_photos from public,anon,authenticated;
grant select on public.directory_photos,public.request_photos to service_role;
notify pgrst, 'reload schema';
commit;
