-- Only GitHub accounts on this list count as developers. Usernames are stored
-- lowercase (GitHub usernames are case-insensitive). A permanent row cannot
-- be removed, so the list can never be emptied from the app.
create table public.allowed_developers (
  github_username text primary key
    check (github_username ~ '^[a-z0-9]([a-z0-9]|-(?=[a-z0-9])){0,38}$'),
  added_by text,
  added_at timestamptz not null default now(),
  permanent boolean not null default false
);

insert into public.allowed_developers (github_username, permanent) values
  ('jrc03c', true),
  ('igormscaldini', false),
  ('willfind', false),
  ('lyudmil', false);

-- The caller's GitHub username, read from the identity Supabase Auth wrote at
-- sign-in. user_metadata in the JWT is not used because users can edit it.
create function private.github_username() returns text
language sql stable security definer set search_path = '' as $$
  select lower(i.identity_data ->> 'user_name')
  from auth.identities i
  where i.user_id = (select auth.uid()) and i.provider = 'github'
  limit 1
$$;
revoke all on function private.github_username() from public, anon;
grant execute on function private.github_username() to authenticated;

-- A developer is now a signed-in, non-anonymous user whose GitHub username is
-- on the list. Definer, so it can read the list from inside the list's own
-- policies without recursing through them.
create or replace function private.is_developer() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null
     and coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) = false
     and exists (
       select 1 from public.allowed_developers d
       where d.github_username = (select private.github_username())
     )
$$;

-- Listed developers read the list, add to it, and remove from it. added_by,
-- added_at, and permanent are filled in by the database, never by the client.
alter table public.allowed_developers
  alter column added_by set default private.github_username();
revoke all on public.allowed_developers from anon, authenticated;
grant select, delete on public.allowed_developers to authenticated;
grant insert (github_username) on public.allowed_developers to authenticated;

alter table public.allowed_developers enable row level security;
create policy "developers read the list" on public.allowed_developers for select to authenticated
  using ((select private.is_developer()));
create policy "developers add to the list" on public.allowed_developers for insert to authenticated
  with check ((select private.is_developer()));
create policy "developers remove from the list" on public.allowed_developers for delete to authenticated
  using ((select private.is_developer()));

create function private.keep_permanent_developers() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.permanent then
    raise exception '% cannot be removed from the developer list', old.github_username
      using errcode = '42501';
  end if;
  return old;
end $$;
create trigger keep_permanent_developers before delete on public.allowed_developers
  for each row execute function private.keep_permanent_developers();

-- Anyone with a real account may delete it, listed or not, so a person who
-- signed in with GitHub but is not (or no longer) a developer can still leave.
create or replace function public.delete_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null
     or coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    raise exception 'only a signed-in developer can delete their account'
      using errcode = '42501';
  end if;
  delete from auth.users where id = (select auth.uid());
end $$;
