begin;
set local lock_timeout = '5s';
-- Only the original 'tutor' and 'student' keys appear in the existing
-- directory and student-photo views. New keys are invisible to old readers.
alter table public.profile_photos drop constraint if exists profile_photos_audience_check;
alter table public.profile_photos add constraint profile_photos_audience_check
  check (audience in ('student','tutor','tutor_requests','tutor_hidden','student_hidden'));
create unique index if not exists photo_per_role on public.profile_photos
  (owner_id,(split_part(audience,'_',1)));

create or replace view public.role_photo_state with (security_barrier=true) as
select s.owner_id, s.revision, s.private,
  coalesce(s.student,hidden.jpeg) as student,
  coalesce(s.tutor,limited.jpeg) as tutor,
  s.student is not null as student_shared,
  case when s.tutor is not null then 'public' when limited.audience='tutor_requests'
       then 'requests' else 'private' end as tutor_mode
from public.owner_photo_state s
left join public.profile_photos hidden on hidden.owner_id=s.owner_id and hidden.audience='student_hidden'
left join public.profile_photos limited on limited.owner_id=s.owner_id and limited.audience in ('tutor_requests','tutor_hidden');

create or replace view public.request_tutor_photos with (security_barrier=true) as
select r.id as request_id, r.student_id, p.jpeg from public.help_requests r
join public.profile_photos p on p.owner_id=r.tutor_id and p.audience in ('tutor','tutor_requests')
where r.student_id<>r.tutor_id and r.status in ('pending','accepted') and (r.booking is null or
  (r.booking->>'start')::timestamptz + case when r.status='accepted' then
  (r.booking->>'minutes')::int*interval '1 minute' else interval '0' end > now());

revoke all on public.role_photo_state,public.request_tutor_photos from public,anon,authenticated,service_role;
grant select on public.role_photo_state,public.request_tutor_photos to service_role;

create or replace function public.save_role_photo(
  p_owner uuid, p_revision text, p_role text, p_mode text, p_source text, p_picture text
) returns boolean language plpgsql security invoker set search_path='' as $$
declare
  prior public.role_photo_state%rowtype;
  student_picture text;
  tutor_picture text;
  student_on boolean;
  tutor_mode text;
  stamp timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text,14));
  select * into prior from public.role_photo_state where owner_id=p_owner;
  if p_revision is distinct from coalesce(prior.revision,'empty') then return false; end if;
  if (p_role in ('student','tutor') and p_mode in ('private','requests','public')
      and (p_role='tutor' or p_mode<>'public')
      and p_source in ('saved','upload','remove')) is not true then raise exception 'Invalid photo setting'; end if;
  student_on := case when p_role='student' then p_mode='requests' else coalesce(prior.student_shared,false) end;
  tutor_mode := case when p_role='tutor' then p_mode else coalesce(prior.tutor_mode,'private') end;
  if p_source='saved' then
    -- Visibility alone must not unify two different historical images.
    student_picture:=coalesce(prior.student,prior.private,prior.tutor);
    tutor_picture:=coalesce(prior.tutor,prior.private,prior.student);
  elsif p_source='upload' then
    student_picture:=p_picture;
    tutor_picture:=p_picture;
  end if;
  if p_source<>'remove' and (student_picture is null or tutor_picture is null) then
    raise exception 'Missing photo';
  end if;
  delete from public.profile_photos where owner_id=p_owner;
  delete from public.private_profile_photos where owner_id=p_owner;
  if p_source<>'remove' then
    stamp:=clock_timestamp();
    if student_picture=tutor_picture and not student_on and tutor_mode='private' then
      insert into public.private_profile_photos(owner_id,jpeg,saved_at) values(p_owner,student_picture,stamp);
    else
      if student_on or student_picture<>tutor_picture then
        insert into public.profile_photos values(p_owner,case when student_on then 'student' else 'student_hidden' end,student_picture,stamp);
      end if;
      if tutor_mode<>'private' or student_picture<>tutor_picture then
        insert into public.profile_photos values(p_owner,case tutor_mode when 'public' then 'tutor' when 'requests' then 'tutor_requests' else 'tutor_hidden' end,tutor_picture,stamp);
      end if;
    end if;
  end if;
  return true;
end $$;
revoke all on function public.save_role_photo(uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.save_role_photo(uuid,text,text,text,text,text) to service_role;
-- An older API cannot safely interpret new consent settings. Fail closed.
revoke execute on function public.set_profile_photo(uuid,text,text,text,boolean,boolean) from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
