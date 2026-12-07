-- Google sign-in: Supabase Auth stores each provider identity (provider +
-- provider subject) in auth.identities, which already supports any number of
-- providers per user, and links a Google identity to an existing user with the
-- same verified email. Google puts the person's name in `full_name`/`name`
-- rather than our sign-up form's `display_name`, so the profile sync reads both.
create or replace function public.sync_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(
      nullif(new.raw_user_meta_data ->> 'display_name', ''),
      nullif(new.raw_user_meta_data ->> 'full_name', ''),
      nullif(new.raw_user_meta_data ->> 'name', '')
    )
  )
  on conflict (id) do update set
    email = excluded.email,
    -- An explicit display_name still wins; a provider name only fills a gap, so
    -- linking Google to an existing account does not overwrite the chosen name.
    display_name = coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), public.profiles.display_name, excluded.display_name);
  return new;
end;
$$;

update public.profiles p set display_name = coalesce(
    nullif(u.raw_user_meta_data ->> 'full_name', ''),
    nullif(u.raw_user_meta_data ->> 'name', ''))
from auth.users u
where u.id = p.id and p.display_name is null;
