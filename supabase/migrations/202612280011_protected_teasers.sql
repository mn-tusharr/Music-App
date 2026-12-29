alter table public.posts
  add column if not exists teaser_text text not null default '',
  add column if not exists audio_teaser_path text;

-- Give existing locked text posts a short, readable excerpt on first rollout.
update public.posts p
set teaser_text = excerpt.body
from public.post_bodies pb
cross join lateral (
  select string_agg(lines.line, E'\n' order by lines.ordinality) as body
  from (
    select line, ordinality
    from regexp_split_to_table(pb.body, E'\n') with ordinality as source(line, ordinality)
    where btrim(line) <> ''
    order by ordinality
    limit 2
  ) lines
) excerpt
where pb.post_id = p.id
  and p.is_teaser
  and p.teaser_text = ''
  and excerpt.body is not null;

grant insert (teaser_text, audio_teaser_path) on public.posts to authenticated;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.can_read_post_body(p_post_id bigint)
returns boolean
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select exists (
    select 1
    from public.posts p
    where p.id = p_post_id
      and (
        not coalesce(p.is_teaser, false)
        or p.author::text = auth.uid()::text
        or exists (
          select 1 from public.requests r
          where r.post_id = p.id
            and r.status = 'accepted'
            and r.from_user::text = auth.uid()::text
        )
      )
      and (
        p.author::text = auth.uid()::text
        or not exists (
          select 1 from public.user_blocks b
          where (b.blocker_id::text = auth.uid()::text and b.blocked_id::text = p.author::text)
             or (b.blocker_id::text = p.author::text and b.blocked_id::text = auth.uid()::text)
        )
      )
  );
$$;

create or replace function private.can_read_post_audio(p_path text)
returns boolean
language sql
stable
security definer
set search_path = public, private, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.posts p
    where (
      (p.is_teaser and p.audio_teaser_path = p_path)
      or (
        p.audio_path = p_path
        and (
          not p.is_teaser
          or p.author::text = auth.uid()::text
          or exists (
            select 1 from public.requests r
            where r.post_id = p.id
              and r.status = 'accepted'
              and r.from_user::text = auth.uid()::text
          )
        )
      )
    )
    and (
      p.author::text = auth.uid()::text
      or not exists (
        select 1 from public.user_blocks b
        where (b.blocker_id::text = auth.uid()::text and b.blocked_id::text = p.author::text)
           or (b.blocker_id::text = p.author::text and b.blocked_id::text = auth.uid()::text)
      )
    )
  );
$$;

revoke all on function private.can_read_post_body(bigint) from public, anon;
revoke all on function private.can_read_post_audio(text) from public, anon;
grant execute on function private.can_read_post_body(bigint) to authenticated;
grant execute on function private.can_read_post_audio(text) to authenticated;

alter table public.post_bodies enable row level security;
revoke select on public.post_bodies from anon, authenticated;
grant select on public.post_bodies to authenticated;

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'post_bodies'
      and cmd in ('SELECT', 'ALL')
  loop
    execute format('drop policy %I on public.post_bodies', existing_policy.policyname);
  end loop;
end
$$;

create policy "creators and accepted collaborators can read full post bodies"
  on public.post_bodies for select to authenticated
  using (private.can_read_post_body(post_id));

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and cmd in ('SELECT', 'ALL')
      and (
        coalesce(qual, '') ilike '%audio%'
        or trim(both '() ' from coalesce(qual, '')) = 'true'
      )
  loop
    execute format('drop policy %I on storage.objects', existing_policy.policyname);
  end loop;
end
$$;

create policy "audio previews and authorized full post audio are readable"
  on storage.objects for select to authenticated
  using (bucket_id = 'audio' and private.can_read_post_audio(name));

notify pgrst, 'reload schema';
