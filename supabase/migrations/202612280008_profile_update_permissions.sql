-- Permit a signed-in creator to edit only their own profile fields used by the app.
grant update (
  name,
  username,
  bio,
  avatar_path,
  skill_tags,
  instruments,
  genres,
  collaboration_preferences,
  work_samples
) on table public.profiles to authenticated;

alter table public.profiles enable row level security;

drop policy if exists "creators can update their own profile" on public.profiles;
create policy "creators can update their own profile"
  on public.profiles
  for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());
