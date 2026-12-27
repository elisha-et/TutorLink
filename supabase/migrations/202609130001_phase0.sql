begin;
-- Public catalog and request operations go through FastAPI.
revoke all on public.help_requests, public.tutor_profiles from public, anon, authenticated;
grant select(id,bio,subjects,availability,scheduling_link),
      insert(id,bio,subjects,availability,scheduling_link),
      update(id,bio,subjects,availability,scheduling_link)
on public.tutor_profiles to authenticated;
grant select,insert,update on public.help_requests, public.tutor_profiles to service_role;

drop policy if exists "Anyone can view tutor profiles" on public.tutor_profiles;
create policy owner_read on public.tutor_profiles for select to authenticated using (auth.uid()=id);

create function public.campus_member() returns boolean language sql stable
security definer set search_path='' as $$
  select exists(select from auth.users where id=auth.uid() and email_confirmed_at is not null
    and email ~* '^[^@[:space:]]+@bison[.]howard[.]edu$')
$$;
revoke all on function public.campus_member() from public;
grant execute on function public.campus_member() to authenticated;
create policy campus_profile on public.profiles as restrictive to authenticated
 using (id=auth.uid() and (select public.campus_member()))
 with check (id=auth.uid() and (select public.campus_member()));
create policy campus_tutor on public.tutor_profiles as restrictive to authenticated
 using (id=auth.uid() and (select public.campus_member()))
 with check (id=auth.uid() and (select public.campus_member()));

create function public.check_campus_email() returns trigger language plpgsql set search_path='' as $$
begin
 if new.email is null or new.email !~* '^[^@[:space:]]+@bison[.]howard[.]edu$' then
   raise exception 'Campus email required';
 end if;
 return new;
end $$;
create trigger campus_email before insert or update of email on auth.users
for each row execute function public.check_campus_email();

-- Keep existing owner reads. Only the backend creates immutable evidence objects.
drop policy if exists "Tutors can upload own transcripts" on storage.objects;
drop policy if exists "Users can update own transcripts" on storage.objects;

create function public.reset_subject_badge() returns trigger language plpgsql set search_path='' as $$
begin
 if old.subjects is distinct from new.subjects then
   new.transcript_verification_data := null;
   new.transcript_verified_at := null;
   new.transcript_verification_status := case when new.transcript_file_url is not null then 'pending' end;
 end if;
 return new;
end $$;
create trigger reset_subject_badge before update of subjects on public.tutor_profiles
for each row execute function public.reset_subject_badge();
commit;
