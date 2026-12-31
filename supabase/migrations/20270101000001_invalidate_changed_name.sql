begin;
set local lock_timeout = '5s';

-- A renamed account must recheck and opt in again, even if renamed back.
-- The revision also invalidates work started before the edit.
create function public.invalidate_course_name() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.course_evidence
    set identity_key=null, published='{}', revision=revision+1
    where tutor_id=new.id;
  return new;
end $$;
revoke all on function public.invalidate_course_name() from public, anon, authenticated, service_role;
create trigger invalidate_course_name after update of name on public.profiles
for each row when (old.name is distinct from new.name)
execute function public.invalidate_course_name();
commit;
