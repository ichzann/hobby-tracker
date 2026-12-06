-- Update 003: security hardening. Run once in Supabase > SQL Editor.

-- 1) New accounts no longer get part of their email address as their visible name.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, name) values (new.id, 'New friend');
  insert into notification_prefs (user_id) values (new.id);
  return new;
end $$;

-- Existing accounts whose visible name is still exactly the first part of their
-- email address get the neutral name instead (they can rename themselves in the app).
update public.profiles p set name = 'New friend'
from auth.users u
where u.id = p.id and lower(p.name) = lower(split_part(u.email, '@', 1));

-- 2) Postgres lets everyone (including visitors who are not signed in) call functions
--    by default. Only signed-in users need them.
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.handle_new_user() from authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;

-- 3) Make sure visitors who are not signed in can never touch the tables.
revoke all on all tables in schema public from anon;
