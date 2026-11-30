-- Hobby tracker: database schema for Supabase
-- Paste this whole file into Supabase > SQL Editor > New query, then Run.
--
-- Privacy model (enforced by the database itself, not just the app):
--   private  hobby: only the owner can see the hobby and its check-ins
--   together hobby: only its members can see it
--   public   hobby: everyone in the owner's group can see it
-- Each hobby belongs to one group. Friends join a group with an invite code.

-- ---------------------------------------------------------------- tables

create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  name        text not null default 'New friend' check (char_length(name) between 1 and 30),
  bio         text not null default '' check (char_length(bio) <= 80),
  avatar_seed integer not null default floor(random() * 1000000)::int,
  created_at  timestamptz not null default now()
);

create table public.groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 40),
  invite_code text not null unique default substr(md5(random()::text || clock_timestamp()::text), 1, 8),
  created_by  uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now()
);

create table public.group_members (
  group_id  uuid not null references public.groups(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table public.hobbies (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references public.groups(id) on delete cascade,
  owner_id   uuid not null references public.profiles(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 40),
  emoji      text not null default '⭐' check (char_length(emoji) <= 8),
  hue        integer not null default 200 check (hue between 0 and 359),
  target     integer not null default 1 check (target between 1 and 31),
  period     text not null default 'week' check (period in ('day', 'week', 'month')),
  visibility text not null default 'public' check (visibility in ('private', 'together', 'public')),
  archived   boolean not null default false,
  created_at timestamptz not null default now()
);

-- Who takes part in a hobby. The owner is always added automatically.
create table public.hobby_members (
  hobby_id uuid not null references public.hobbies(id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  primary key (hobby_id, user_id)
);

create table public.checkins (
  id         uuid primary key default gen_random_uuid(),
  hobby_id   uuid not null references public.hobbies(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  note       text not null default '' check (char_length(note) <= 500),
  photo_path text,
  voice_path text,
  voice_secs integer check (voice_secs between 1 and 120)
);
create index checkins_hobby_time on public.checkins (hobby_id, created_at desc);
create index checkins_user_time  on public.checkins (user_id, created_at desc);

-- "Did it together": people tagged in a check-in (it counts for them too)
create table public.checkin_with (
  checkin_id uuid not null references public.checkins(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  primary key (checkin_id, user_id)
);

create table public.reactions (
  checkin_id uuid not null references public.checkins(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  emoji      text not null check (emoji in ('🔥', '👏', '💪', '😂', '❤️')),
  created_at timestamptz not null default now(),
  primary key (checkin_id, user_id, emoji)
);

create table public.comments (
  id         uuid primary key default gen_random_uuid(),
  checkin_id uuid not null references public.checkins(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 300),
  created_at timestamptz not null default now()
);

-- Notifications
create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);

create table public.notification_prefs (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  together   boolean not null default true,
  friends    text    not null default 'summary' check (friends in ('off', 'summary', 'every')),
  social     boolean not null default true,
  remind     boolean not null default true,
  quiet      boolean not null default true,
  quiet_from time    not null default '22:00',
  quiet_to   time    not null default '08:00',
  timezone   text    not null default 'Europe/Berlin'
);

create table public.mutes (
  user_id       uuid not null references public.profiles(id) on delete cascade,
  muted_user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (user_id, muted_user_id)
);

-- ---------------------------------------------------------------- helper functions
-- SECURITY DEFINER so the privacy rules below can look things up without
-- running into their own rules (which would loop).

create function public.is_group_member(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members where group_id = g and user_id = auth.uid());
$$;

create function public.shares_group(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from group_members a join group_members b on a.group_id = b.group_id
    where a.user_id = auth.uid() and b.user_id = other);
$$;

create function public.is_hobby_member(h uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from hobby_members where hobby_id = h and user_id = auth.uid());
$$;

create function public.can_see_hobby(h uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from hobbies x where x.id = h and (
      (x.visibility = 'public' and is_group_member(x.group_id))
      or is_hobby_member(x.id)));
$$;

create function public.can_see_checkin(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from checkins where id = c and can_see_hobby(hobby_id));
$$;

create function public.is_hobby_owner(h uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from hobbies where id = h and owner_id = auth.uid());
$$;

-- ---------------------------------------------------------------- triggers

-- New sign-up -> profile + default notification settings
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, name) values (new.id, coalesce(nullif(split_part(new.email, '@', 1), ''), 'New friend'));
  insert into notification_prefs (user_id) values (new.id);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- New hobby -> owner becomes a member
create function public.add_owner_as_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into hobby_members (hobby_id, user_id) values (new.id, new.owner_id) on conflict do nothing;
  return new;
end $$;
create trigger hobby_owner_member after insert on public.hobbies
  for each row execute function public.add_owner_as_member();

-- Only "together" hobbies can have members other than the owner,
-- and only people from the same group.
create function public.check_hobby_member() returns trigger
language plpgsql security definer set search_path = public as $$
declare h hobbies;
begin
  select * into h from hobbies where id = new.hobby_id;
  if new.user_id <> h.owner_id then
    if h.visibility <> 'together' then
      raise exception 'Only together hobbies can have other members';
    end if;
    if not exists (select 1 from group_members where group_id = h.group_id and user_id = new.user_id) then
      raise exception 'That person is not in this group';
    end if;
  end if;
  return new;
end $$;
create trigger hobby_member_check before insert on public.hobby_members
  for each row execute function public.check_hobby_member();

-- A hobby that stops being "together" drops its other members
create function public.trim_hobby_members() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.visibility <> 'together' then
    delete from hobby_members where hobby_id = new.id and user_id <> new.owner_id;
  end if;
  return new;
end $$;
create trigger hobby_visibility_change after update of visibility on public.hobbies
  for each row execute function public.trim_hobby_members();

-- Tagged people must take part in the hobby
create function public.check_checkin_with() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from checkins c join hobby_members m on m.hobby_id = c.hobby_id
    where c.id = new.checkin_id and m.user_id = new.user_id) then
    raise exception 'You can only tag people who do this hobby with you';
  end if;
  return new;
end $$;
create trigger checkin_with_check before insert on public.checkin_with
  for each row execute function public.check_checkin_with();

-- ---------------------------------------------------------------- group functions

create function public.create_group(group_name text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  insert into groups (name, created_by) values (group_name, auth.uid()) returning * into g;
  insert into group_members (group_id, user_id) values (g.id, auth.uid());
  return g;
end $$;

create function public.join_group(code text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into g from groups where invite_code = lower(trim(code));
  if g.id is null then raise exception 'Invite code not found'; end if;
  insert into group_members (group_id, user_id) values (g.id, auth.uid()) on conflict do nothing;
  return g;
end $$;

-- ---------------------------------------------------------------- privacy rules (RLS)

alter table public.profiles           enable row level security;
alter table public.groups             enable row level security;
alter table public.group_members      enable row level security;
alter table public.hobbies            enable row level security;
alter table public.hobby_members      enable row level security;
alter table public.checkins           enable row level security;
alter table public.checkin_with       enable row level security;
alter table public.reactions          enable row level security;
alter table public.comments           enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.notification_prefs enable row level security;
alter table public.mutes              enable row level security;

-- profiles: see yourself and people in your groups; edit only yourself
create policy "profiles read"   on public.profiles for select using (id = auth.uid() or shares_group(id));
create policy "profiles update" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

-- groups: visible to members; created and joined only through the functions above
create policy "groups read" on public.groups for select using (is_group_member(id));
create policy "groups rename" on public.groups for update using (created_by = auth.uid());

create policy "members read"  on public.group_members for select using (is_group_member(group_id));
create policy "members leave" on public.group_members for delete using (user_id = auth.uid());

-- hobbies
create policy "hobbies read"   on public.hobbies for select using (owner_id = auth.uid() or can_see_hobby(id));
create policy "hobbies create" on public.hobbies for insert
  with check (owner_id = auth.uid() and is_group_member(group_id));
create policy "hobbies update" on public.hobbies for update using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and is_group_member(group_id));
create policy "hobbies delete" on public.hobbies for delete using (owner_id = auth.uid());

-- hobby members: owner adds/removes people; anyone can leave
create policy "hobby members read"   on public.hobby_members for select using (can_see_hobby(hobby_id));
create policy "hobby members add"    on public.hobby_members for insert with check (is_hobby_owner(hobby_id));
create policy "hobby members remove" on public.hobby_members for delete
  using (is_hobby_owner(hobby_id) or user_id = auth.uid());

-- check-ins: only members of a hobby can check in to it
create policy "checkins read"   on public.checkins for select using (can_see_hobby(hobby_id));
-- media paths must point into your own folder, so nobody can "borrow" someone else's private photo
create policy "checkins create" on public.checkins for insert
  with check (user_id = auth.uid() and is_hobby_member(hobby_id)
    and coalesce(photo_path, auth.uid()::text || '/') like auth.uid()::text || '/%'
    and coalesce(voice_path, auth.uid()::text || '/') like auth.uid()::text || '/%');
create policy "checkins update" on public.checkins for update using (user_id = auth.uid())
  with check (user_id = auth.uid()
    and coalesce(photo_path, auth.uid()::text || '/') like auth.uid()::text || '/%'
    and coalesce(voice_path, auth.uid()::text || '/') like auth.uid()::text || '/%');
create policy "checkins delete" on public.checkins for delete using (user_id = auth.uid());

create policy "with read" on public.checkin_with for select using (can_see_checkin(checkin_id));
create policy "with add"  on public.checkin_with for insert
  with check (exists (select 1 from public.checkins c where c.id = checkin_id and c.user_id = auth.uid()));

-- reactions and comments: anyone who can see the check-in
create policy "reactions read"   on public.reactions for select using (can_see_checkin(checkin_id));
create policy "reactions add"    on public.reactions for insert with check (user_id = auth.uid() and can_see_checkin(checkin_id));
create policy "reactions remove" on public.reactions for delete using (user_id = auth.uid());

create policy "comments read"   on public.comments for select using (can_see_checkin(checkin_id));
create policy "comments add"    on public.comments for insert with check (user_id = auth.uid() and can_see_checkin(checkin_id));
create policy "comments delete" on public.comments for delete using (user_id = auth.uid());

-- your own notification stuff only
create policy "push own"  on public.push_subscriptions for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "prefs own" on public.notification_prefs for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "mutes own" on public.mutes for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------- access for signed-in users
-- Newer Supabase projects don't open tables to the app by default. Signed-in users
-- get access here; the privacy rules below still decide which rows they see.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.handle_new_user() from authenticated;

-- ---------------------------------------------------------------- photos and voice notes
-- STORAGE-START (needs Supabase Storage; skipped in local tests)
-- Private bucket. Files go to  <user id>/<check-in id>/photo.jpg  or  .../voice.m4a
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', false, 5242880)
on conflict (id) do nothing;

create policy "media upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "media delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

-- You can open a file only if you can see the check-in it belongs to
create policy "media read if checkin visible" on storage.objects for select to authenticated
  using (bucket_id = 'media' and exists (
    select 1 from public.checkins c
    where (c.photo_path = name or c.voice_path = name) and public.can_see_hobby(c.hobby_id)));
-- STORAGE-END
