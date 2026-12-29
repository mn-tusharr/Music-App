create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_no_self_block check (blocker_id <> blocked_id)
);

create table if not exists public.conversation_mutes (
  user_id uuid not null references auth.users(id) on delete cascade,
  peer_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, peer_id),
  constraint conversation_mutes_no_self_mute check (user_id <> peer_id)
);

create table if not exists public.content_reports (
  id bigint generated always as identity primary key,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reported_user_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in ('post', 'message', 'profile')),
  target_id text not null,
  reason text not null check (reason in ('spam', 'harassment', 'hate', 'sexual_content', 'copyright', 'other')),
  details text not null default '',
  status text not null default 'open' check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  check (reporter_id <> reported_user_id),
  check (char_length(details) <= 1000)
);

alter table public.user_blocks enable row level security;
alter table public.conversation_mutes enable row level security;
alter table public.content_reports enable row level security;

drop policy if exists "users manage their own blocks" on public.user_blocks;
create policy "users manage their own blocks"
  on public.user_blocks for all to authenticated
  using (blocker_id = auth.uid())
  with check (blocker_id = auth.uid() and blocked_id <> auth.uid());

drop policy if exists "users manage their own conversation mutes" on public.conversation_mutes;
create policy "users manage their own conversation mutes"
  on public.conversation_mutes for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and peer_id <> auth.uid());

drop policy if exists "reporters can read their own reports" on public.content_reports;
create policy "reporters can read their own reports"
  on public.content_reports for select to authenticated
  using (reporter_id = auth.uid());

revoke all on public.user_blocks, public.conversation_mutes, public.content_reports from public, anon, authenticated;
grant select, delete on public.user_blocks to authenticated;
grant insert (blocker_id, blocked_id) on public.user_blocks to authenticated;
grant select, delete on public.conversation_mutes to authenticated;
grant insert (user_id, peer_id) on public.conversation_mutes to authenticated;
grant select on public.content_reports to authenticated;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.user_pair_is_blocked(p_left text, p_right text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.user_blocks b
    where (b.blocker_id::text = p_left and b.blocked_id::text = p_right)
       or (b.blocker_id::text = p_right and b.blocked_id::text = p_left)
  );
$$;
revoke all on function private.user_pair_is_blocked(text, text) from public, anon;
grant execute on function private.user_pair_is_blocked(text, text) to authenticated;

create or replace function public.submit_content_report(
  p_post_id bigint,
  p_message_id bigint,
  p_profile_user_id uuid,
  p_reason text,
  p_details text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  reporter text := auth.uid()::text;
  reported_user text;
  target_type text;
  target_id text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to report content.';
  end if;
  if num_nonnulls(p_post_id, p_message_id, p_profile_user_id) <> 1 then
    raise exception 'Choose one post, message, or profile to report.';
  end if;
  if p_reason not in ('spam', 'harassment', 'hate', 'sexual_content', 'copyright', 'other') then
    raise exception 'Choose a valid report reason.';
  end if;

  if p_post_id is not null then
    select author::text into reported_user from public.posts where id = p_post_id;
    target_type := 'post';
    target_id := p_post_id::text;
  elsif p_message_id is not null then
    select sender::text into reported_user
    from public.messages
    where id = p_message_id
      and recipient::text = reporter
      and sender::text <> reporter;
    target_type := 'message';
    target_id := p_message_id::text;
  else
    select id::text into reported_user from public.profiles where id = p_profile_user_id;
    target_type := 'profile';
    target_id := p_profile_user_id::text;
  end if;

  if reported_user is null then
    raise exception 'That content could not be found.';
  end if;
  if reporter = reported_user then
    raise exception 'You can’t report your own content.';
  end if;

  insert into public.content_reports (reporter_id, reported_user_id, target_type, target_id, reason, details)
  values (auth.uid(), reported_user::uuid, target_type, target_id, p_reason, left(trim(coalesce(p_details, '')), 1000));
end;
$$;

revoke all on function public.submit_content_report(bigint, bigint, uuid, text, text) from public, anon;
grant execute on function public.submit_content_report(bigint, bigint, uuid, text, text) to authenticated;

drop policy if exists "accepted collaborators can read chat messages" on public.messages;
create policy "accepted collaborators can read chat messages"
  on public.messages for select to authenticated
  using (
    auth.uid()::text in (sender::text, recipient::text)
    and not private.user_pair_is_blocked(sender::text, recipient::text)
    and exists (
      select 1
      from public.requests r
      join public.posts p on p.id = r.post_id
      where r.status = 'accepted'
        and r.post_id = messages.post_id
        and (
          (r.from_user::text = messages.sender::text and p.author::text = messages.recipient::text)
          or (p.author::text = messages.sender::text and r.from_user::text = messages.recipient::text)
        )
    )
  );

drop policy if exists "accepted collaborators can send chat messages" on public.messages;
create policy "accepted collaborators can send chat messages"
  on public.messages for insert to authenticated
  with check (
    sender::text = auth.uid()::text
    and not private.user_pair_is_blocked(sender::text, recipient::text)
    and exists (
      select 1
      from public.requests r
      join public.posts p on p.id = r.post_id
      where r.status = 'accepted'
        and r.post_id = messages.post_id
        and (
          (r.from_user::text = auth.uid()::text and p.author::text = messages.recipient::text)
          or (p.author::text = auth.uid()::text and r.from_user::text = messages.recipient::text)
        )
    )
  );

drop policy if exists "recipients can mark accepted messages delivered" on public.messages;
create policy "recipients can mark accepted messages delivered"
  on public.messages for update to authenticated
  using (
    recipient::text = auth.uid()::text and delivered_at is null
    and not private.user_pair_is_blocked(sender::text, recipient::text)
    and exists (
      select 1 from public.requests r join public.posts p on p.id = r.post_id
      where r.status = 'accepted' and r.post_id = messages.post_id
        and ((r.from_user::text = messages.sender::text and p.author::text = messages.recipient::text)
          or (p.author::text = messages.sender::text and r.from_user::text = messages.recipient::text))
    )
  )
  with check (
    recipient::text = auth.uid()::text and delivered_at is not null
    and not private.user_pair_is_blocked(sender::text, recipient::text)
    and exists (
      select 1 from public.requests r join public.posts p on p.id = r.post_id
      where r.status = 'accepted' and r.post_id = messages.post_id
        and ((r.from_user::text = messages.sender::text and p.author::text = messages.recipient::text)
          or (p.author::text = messages.sender::text and r.from_user::text = messages.recipient::text))
    )
  );

drop policy if exists "recipients can mark accepted messages read" on public.messages;
create policy "recipients can mark accepted messages read"
  on public.messages for update to authenticated
  using (
    recipient::text = auth.uid()::text and read_at is null
    and not private.user_pair_is_blocked(sender::text, recipient::text)
    and exists (
      select 1 from public.requests r join public.posts p on p.id = r.post_id
      where r.status = 'accepted' and r.post_id = messages.post_id
        and ((r.from_user::text = messages.sender::text and p.author::text = messages.recipient::text)
          or (p.author::text = messages.sender::text and r.from_user::text = messages.recipient::text))
    )
  )
  with check (
    recipient::text = auth.uid()::text and read_at is not null and delivered_at is not null
    and not private.user_pair_is_blocked(sender::text, recipient::text)
    and exists (
      select 1 from public.requests r join public.posts p on p.id = r.post_id
      where r.status = 'accepted' and r.post_id = messages.post_id
        and ((r.from_user::text = messages.sender::text and p.author::text = messages.recipient::text)
          or (p.author::text = messages.sender::text and r.from_user::text = messages.recipient::text))
    )
  );

drop policy if exists "chat media participants can read" on storage.objects;
create policy "chat media participants can read"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'chat-media'
    and (split_part(name, '/', 1) = auth.uid()::text or split_part(name, '/', 2) = auth.uid()::text)
    and not private.user_pair_is_blocked(split_part(name, '/', 1), split_part(name, '/', 2))
    and exists (
      select 1 from public.requests r join public.posts p on p.id = r.post_id
      where r.status = 'accepted'
        and ((r.from_user::text = split_part(name, '/', 1) and p.author::text = split_part(name, '/', 2))
          or (p.author::text = split_part(name, '/', 1) and r.from_user::text = split_part(name, '/', 2)))
    )
  );

drop policy if exists "chat participants can upload media" on storage.objects;
create policy "chat participants can upload media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'chat-media'
    and split_part(name, '/', 1) = auth.uid()::text
    and not private.user_pair_is_blocked(split_part(name, '/', 1), split_part(name, '/', 2))
    and exists (
      select 1 from public.requests r join public.posts p on p.id = r.post_id
      where r.status = 'accepted'
        and ((r.from_user::text = auth.uid()::text and p.author::text = split_part(name, '/', 2))
          or (p.author::text = auth.uid()::text and r.from_user::text = split_part(name, '/', 2)))
    )
  );

create or replace function public.submit_collaboration_request(p_post_id bigint, p_accept_terms boolean, p_terms_version text)
returns void language plpgsql security definer set search_path = public, private, pg_temp as $$
declare post_author text;
begin
  if auth.uid() is null then raise exception 'Sign in to request a collaboration.'; end if;
  if p_accept_terms is distinct from true or p_terms_version is distinct from 'half-song-v1' then
    raise exception 'Review and accept the current collaboration terms before sending a request.';
  end if;
  select author::text into post_author from public.posts where id = p_post_id;
  if post_author is null then raise exception 'This post could not be found.'; end if;
  if post_author = auth.uid()::text then raise exception 'You cannot request a collaboration on your own post.'; end if;
  if private.user_pair_is_blocked(auth.uid()::text, post_author) then raise exception 'This collaboration is unavailable.'; end if;
  insert into public.requests (post_id, from_user, status, agreement_version, agreement_terms, from_terms_accepted_at)
  values (
    p_post_id, auth.uid(), 'pending', 'half-song-v1',
    E'Both collaborators own an equal share of new work created together.\nBoth collaborators are credited wherever the collaboration is shared.\nNeither collaborator may publish, release, license, or monetize the collaboration without the other collaborator’s written agreement.\nEach person keeps ownership of work they created before this collaboration.', now()
  );
end;
$$;

create or replace function public.accept_collaboration_terms(p_request_id bigint, p_accept_terms boolean, p_terms_version text)
returns void language plpgsql security definer set search_path = public, private, pg_temp as $$
declare collaboration public.requests%rowtype; post_author text; current_user_id text := auth.uid()::text;
begin
  if auth.uid() is null then raise exception 'Sign in to accept the collaboration terms.'; end if;
  if p_accept_terms is distinct from true then raise exception 'Confirm that you reviewed and accept the collaboration terms.'; end if;
  select r.* into collaboration from public.requests r where r.id = p_request_id for update;
  if not found then raise exception 'This collaboration request could not be found.'; end if;
  if collaboration.status <> 'pending' then raise exception 'This request is no longer waiting for acceptance.'; end if;
  if collaboration.agreement_version <> 'half-song-v1' or p_terms_version is distinct from collaboration.agreement_version then
    raise exception 'These terms have changed. Refresh the request and review the latest version.';
  end if;
  select author::text into post_author from public.posts where id = collaboration.post_id;
  if private.user_pair_is_blocked(collaboration.from_user::text, post_author) then raise exception 'This collaboration is unavailable.'; end if;
  if collaboration.from_user::text = current_user_id then
    update public.requests set from_terms_accepted_at = coalesce(from_terms_accepted_at, now()),
      status = case when to_terms_accepted_at is not null then 'accepted' else 'pending' end where id = p_request_id;
  elsif post_author = current_user_id then
    update public.requests set to_terms_accepted_at = coalesce(to_terms_accepted_at, now()),
      status = case when from_terms_accepted_at is not null then 'accepted' else 'pending' end where id = p_request_id;
  else raise exception 'Only the two collaborators can accept these terms.';
  end if;
end;
$$;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversation_mutes'
    ) then
      execute 'alter publication supabase_realtime add table public.conversation_mutes';
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'user_blocks'
    ) then
      execute 'alter publication supabase_realtime add table public.user_blocks';
    end if;
  end if;
end
$$;
