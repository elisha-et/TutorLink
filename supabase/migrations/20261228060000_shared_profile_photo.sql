begin;
set local lock_timeout = '5s';

-- Retain the thumbnail privately when neither audience is enabled. Existing
-- audience rows and the two restricted read views remain unchanged on upgrade.
create table if not exists public.private_profile_photos (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  jpeg text not null check (length(jpeg) between 4 and 131072),
  saved_at timestamptz not null default clock_timestamp()
);
alter table public.private_profile_photos enable row level security;
revoke all on public.private_profile_photos from public, anon, authenticated;
grant select, insert, delete on public.private_profile_photos to service_role;

-- Retain distinct legacy photos until an owner explicitly picks one or replaces both.
create or replace view public.owner_photo_state with (security_barrier=true) as
select owner_id, max(jpeg) filter (where audience='student') as student,
       max(jpeg) filter (where audience='tutor') as tutor,
       max(jpeg) filter (where audience='private') as private,
       string_agg(audience || floor(extract(epoch from stamp)*1000000)::text, '-' order by audience) as revision
from (
  select owner_id, audience, jpeg, shared_at as stamp from public.profile_photos
  union all
  select owner_id, 'private', jpeg, saved_at from public.private_profile_photos
) photos group by owner_id;
revoke all on public.owner_photo_state from public, anon, authenticated;
grant select on public.owner_photo_state to service_role;

-- Server-only. Keep concurrent tabs from publishing a newer, unseen photo.
create or replace function public.set_profile_photo(
  p_owner uuid, p_revision text, p_source text, p_picture text,
  p_student boolean, p_tutor boolean
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  old_photo public.owner_photo_state%rowtype;
  picture text;
  stamp timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text, 14));
  select * into old_photo from public.owner_photo_state where owner_id = p_owner;
  if p_revision is distinct from coalesce(old_photo.revision, 'empty') then
    return false;
  end if;
  case p_source
    when 'upload' then picture := p_picture;
    when 'student' then picture := old_photo.student;
    when 'tutor' then picture := old_photo.tutor;
    when 'private' then picture := old_photo.private;
    when 'remove' then picture := null;
    else raise exception 'Unknown photo source';
  end case;
  if p_source <> 'remove' and picture is null then raise exception 'Missing photo'; end if;
  if p_student is null or p_tutor is null then raise exception 'Missing audience'; end if;

  delete from public.profile_photos where owner_id=p_owner;
  delete from public.private_profile_photos where owner_id=p_owner;
  stamp := clock_timestamp();
  if picture is not null then
    if p_student then
      insert into public.profile_photos values (p_owner,'student',picture,stamp);
    end if;
    if p_tutor then
      insert into public.profile_photos values (p_owner,'tutor',picture,stamp);
    end if;
    if not p_student and not p_tutor then
      insert into public.private_profile_photos values (p_owner,picture,stamp);
    end if;
  end if;
  return true;
end;
$$;
revoke all on function public.set_profile_photo(uuid,text,text,text,boolean,boolean) from public,anon,authenticated;
grant execute on function public.set_profile_photo(uuid,text,text,text,boolean,boolean) to service_role;
notify pgrst, 'reload schema';
commit;
