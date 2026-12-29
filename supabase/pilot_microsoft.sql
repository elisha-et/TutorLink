-- Isolated pilot only. This is not part of the production migration chain.
-- Install with Azure OFF. No entries or sign-in grants are created here.
begin;
set local lock_timeout = '5s';
create schema tutorlink_pilot;
revoke all on schema tutorlink_pilot from public, anon, authenticated, service_role;
create table tutorlink_pilot.members (
  account uuid primary key references auth.users(id),
  object_id uuid not null unique check (object_id <> '00000000-0000-0000-0000-000000000000'),
  confirmed_address text not null unique check (
    confirmed_address = lower(confirmed_address) and
    confirmed_address ~ '^[^@[:space:]]+@bison[.]howard[.]edu$')
);
alter table tutorlink_pilot.members enable row level security;
revoke all on tutorlink_pilot.members from public, anon, authenticated, service_role;

-- Supabase Auth verifies signature, audience, issuer and expiry before setting
-- identity_data. Never substitute raw_user_meta_data for provider data.
create function tutorlink_pilot.allowed(uid uuid, subject text, data jsonb)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from tutorlink_pilot.members m
    join auth.users u on u.id=m.account
    join public.profiles p on p.id=m.account
    where m.account=uid and u.email_confirmed_at is not null
      and lower(u.email)=m.confirmed_address and lower(data->>'email')=m.confirmed_address
      and lower(data#>>'{custom_claims,email}')=m.confirmed_address
      and data->'email_verified'='true'::jsonb
      and length(subject)>0 and data->>'sub'=subject
      and data->>'iss'='https://login.microsoftonline.com/02ac0c07-b75f-46bf-9b13-3630ba94bb69/v2.0'
      and data#>>'{custom_claims,tid}'='02ac0c07-b75f-46bf-9b13-3630ba94bb69'
      and data#>>'{custom_claims,oid}'=m.object_id::text
      and data#>'{custom_claims,acct}' in ('0'::jsonb,'"0"'::jsonb)
      and data#>'{custom_claims,xms_edov}' in ('true'::jsonb,'"true"'::jsonb,'"1"'::jsonb)
  )
$$;

create function tutorlink_pilot.guard_identity() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and (old.provider='azure' or new.provider='azure')
     and (old.user_id,old.provider,old.provider_id) is distinct from
         (new.user_id,new.provider,new.provider_id) then
    raise exception 'Identity change unavailable';
  end if;
  if new.provider='azure' and not tutorlink_pilot.allowed(new.user_id,new.provider_id,new.identity_data) then
    raise exception 'Sign-in unavailable';
  end if;
  return new;
end $$;
do $$ begin
  if exists(select 1 from auth.identities where provider='azure') then
    raise exception 'Requires a clean pilot';
  end if;
end $$;
create unique index tutorlink_one_azure on auth.identities(user_id) where provider='azure';
create trigger tutorlink_azure before insert or update on auth.identities
  for each row execute function tutorlink_pilot.guard_identity();

-- Null checks installation and enrollment without returning any identifiers.
create function public.microsoft_pilot_ready(account_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from pg_catalog.pg_trigger
    where tgname='tutorlink_azure' and tgrelid='auth.identities'::regclass
      and tgfoid='tutorlink_pilot.guard_identity()'::regprocedure and tgenabled in ('O','A'))
    and case when account_id is null then exists(select 1 from tutorlink_pilot.members)
      else exists(select 1 from auth.identities i where i.provider='azure'
        and i.user_id=account_id and tutorlink_pilot.allowed(i.user_id,i.provider_id,i.identity_data))
      end
$$;
revoke all on all functions in schema tutorlink_pilot from public, anon, authenticated, service_role;
revoke all on function public.microsoft_pilot_ready(uuid) from public, anon, authenticated;
grant execute on function public.microsoft_pilot_ready(uuid) to service_role;
notify pgrst,'reload schema';
commit;
