begin;
set local lock_timeout = '5s';

-- Narrow the remaining client grants. Keep the existing owner and campus policies.
revoke all on public.profiles from public, anon, authenticated;
grant select(id, role, roles, active_role, name, phone),
      insert(id, role, roles, active_role, name, phone),
      update(role, roles, active_role, name, phone)
on public.profiles to authenticated;

-- A stale editor cannot safely save after its wildcard read is denied.
-- This compatibility check supplements owner RLS. It is not an identity check.
create policy current_tutor_editor on public.tutor_profiles as restrictive
for update to authenticated using (true) with check (
  coalesce(nullif(current_setting('request.headers',true),'')::jsonb
           ->> 'x-client-info','') = 'tutorlink-web/2'
);

create policy campus_transcript_folder on storage.objects as restrictive
for all to authenticated using (
  bucket_id <> 'transcripts' or
  ((storage.foldername(name))[1] = auth.uid()::text and (select public.campus_member()))
) with check (bucket_id <> 'transcripts');

-- New server decisions can be distinguished without rewriting historical evidence.
alter table public.tutor_profiles add column transcript_review_version smallint;
create or replace function public.reset_subject_badge() returns trigger
language plpgsql set search_path='' as $$
begin
 if old.subjects is distinct from new.subjects then
   new.transcript_review_version := null;
   new.transcript_verification_status := case when new.transcript_file_url is not null then 'pending' end;
 end if;
 return new;
end $$;

-- A privileged projection lets the API check current confirmation without
-- granting clients access to the Auth schema or returning contact information.
create view public.tutor_catalog with (security_barrier=true) as
select t.id, p.name, t.bio, t.subjects, t.availability,
       coalesce(t.transcript_review_version=1 and
                t.transcript_verification_status='verified',false) as is_verified
from public.tutor_profiles t
join public.profiles p on p.id=t.id
join auth.users u on u.id=t.id
where u.email_confirmed_at is not null
  and u.email ~* '^[^@[:space:]]+@bison[.]howard[.]edu$'
  and (case when coalesce(cardinality(p.roles),0)=0 then p.role='tutor'
            else 'tutor'=any(p.roles) end);
revoke all on public.tutor_catalog from public, anon, authenticated;
grant select on public.tutor_catalog to service_role;
notify pgrst, 'reload schema';
commit;
