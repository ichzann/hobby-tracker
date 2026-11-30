-- Update 002: new members need approval, the group owner can remove members and
-- reset the invite link, and hobbies can have fixed days (e.g. Tue + Sat).
-- Run once in Supabase > SQL Editor. Safe to run on the existing database.

-- ---------------------------------------------------------------- new columns
alter table public.group_members add column if not exists status text not null default 'active'
  check (status in ('pending', 'active'));

-- Planned weekdays, 1 = Monday ... 7 = Sunday. Empty = any day.
alter table public.hobbies add column if not exists days smallint[]
  check (days is null or (days <@ array[1,2,3,4,5,6,7]::smallint[] and cardinality(days) between 1 and 7));

-- ---------------------------------------------------------------- helper functions
-- Only accepted members count as members.
create or replace function public.is_group_member(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members where group_id = g and user_id = auth.uid() and status = 'active');
$$;

create or replace function public.has_membership(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members where group_id = g and user_id = auth.uid());
$$;

create or replace function public.is_group_admin(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from groups where id = g and created_by = auth.uid());
$$;

create or replace function public.shares_group(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from group_members a join group_members b on a.group_id = b.group_id
    where a.user_id = auth.uid() and b.user_id = other and a.status = 'active' and b.status = 'active');
$$;

-- You see a profile if it's yours, you're in a group together, or they asked to join your group.
create or replace function public.can_see_profile(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select other = auth.uid() or shares_group(other) or exists (
    select 1 from group_members m join groups g on g.id = m.group_id
    where m.user_id = other and g.created_by = auth.uid());
$$;

-- Joining now creates a request (the owner is let in straight away).
create or replace function public.join_group(code text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into g from groups where invite_code = lower(trim(code));
  if g.id is null then raise exception 'Invite code not found'; end if;
  insert into group_members (group_id, user_id, status)
  values (g.id, auth.uid(), case when g.created_by = auth.uid() then 'active' else 'pending' end)
  on conflict do nothing;
  return g;
end $$;

create or replace function public.reset_invite_code(g uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not is_group_admin(g) then raise exception 'Only the group owner can reset the invite link'; end if;
  update groups set invite_code = substr(md5(random()::text || clock_timestamp()::text), 1, 8)
  where id = g returning invite_code into c;
  return c;
end $$;

-- Together partners must be accepted members.
create or replace function public.check_hobby_member() returns trigger
language plpgsql security definer set search_path = public as $$
declare h hobbies;
begin
  select * into h from hobbies where id = new.hobby_id;
  if new.user_id <> h.owner_id then
    if h.visibility <> 'together' then
      raise exception 'Only together hobbies can have other members';
    end if;
    if not exists (select 1 from group_members where group_id = h.group_id and user_id = new.user_id and status = 'active') then
      raise exception 'That person is not in this group';
    end if;
  end if;
  return new;
end $$;

-- The owner can't leave or be removed (the group would have no one to accept people).
create or replace function public.protect_group_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from groups where id = old.group_id and created_by = old.user_id) then
    raise exception 'The group owner can’t leave or be removed';
  end if;
  return old;
end $$;
drop trigger if exists group_owner_stays on public.group_members;
create trigger group_owner_stays before delete on public.group_members
  for each row execute function public.protect_group_owner();

-- Someone who leaves or is removed takes their hobbies in that group with them
-- and is taken out of other people's together hobbies.
create or replace function public.cleanup_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from hobby_members hm using hobbies h
    where h.id = hm.hobby_id and h.group_id = old.group_id and hm.user_id = old.user_id and h.owner_id <> old.user_id;
  delete from checkins c using hobbies h
    where h.id = c.hobby_id and h.group_id = old.group_id and c.user_id = old.user_id;
  delete from hobbies where group_id = old.group_id and owner_id = old.user_id;
  return old;
end $$;
drop trigger if exists group_member_cleanup on public.group_members;
create trigger group_member_cleanup after delete on public.group_members
  for each row execute function public.cleanup_member();

-- ---------------------------------------------------------------- privacy rules
drop policy if exists "groups read" on public.groups;
create policy "groups read" on public.groups for select using (has_membership(id));

drop policy if exists "members read" on public.group_members;
create policy "members read" on public.group_members for select
  using (is_group_member(group_id) or user_id = auth.uid() or is_group_admin(group_id));

drop policy if exists "members approve" on public.group_members;
create policy "members approve" on public.group_members for update
  using (is_group_admin(group_id)) with check (is_group_admin(group_id));

drop policy if exists "members leave" on public.group_members;
drop policy if exists "members leave or remove" on public.group_members;
create policy "members leave or remove" on public.group_members for delete
  using (user_id = auth.uid() or is_group_admin(group_id));

drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select using (can_see_profile(id));

grant execute on all functions in schema public to authenticated;
revoke execute on function public.handle_new_user() from authenticated;
