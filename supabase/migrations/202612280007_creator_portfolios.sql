alter table public.profiles
  add column if not exists skill_tags text[] not null default '{}',
  add column if not exists instruments text[] not null default '{}',
  add column if not exists genres text[] not null default '{}',
  add column if not exists collaboration_preferences text[] not null default '{}',
  add column if not exists work_samples jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_skill_tags_limit') then
    alter table public.profiles add constraint profiles_skill_tags_limit
      check (cardinality(skill_tags) <= 12);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_instruments_limit') then
    alter table public.profiles add constraint profiles_instruments_limit
      check (cardinality(instruments) <= 12);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_genres_limit') then
    alter table public.profiles add constraint profiles_genres_limit
      check (cardinality(genres) <= 12);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_collaboration_preferences_limit') then
    alter table public.profiles add constraint profiles_collaboration_preferences_limit
      check (cardinality(collaboration_preferences) <= 12);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_work_samples_shape') then
    alter table public.profiles add constraint profiles_work_samples_shape
      check (jsonb_typeof(work_samples) = 'array' and jsonb_array_length(work_samples) <= 6);
  end if;
end
$$;
