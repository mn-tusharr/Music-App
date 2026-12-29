alter table public.messages
  add column if not exists attachment_path text,
  add column if not exists attachment_name text,
  add column if not exists attachment_type text,
  add column if not exists attachment_size bigint,
  add column if not exists attachment_duration double precision,
  add column if not exists reply_to text;

create index if not exists messages_reply_to_idx
  on public.messages (reply_to)
  where reply_to is not null;

grant select on table public.messages to authenticated;
revoke insert on table public.messages from public, anon, authenticated;
revoke insert (id, created_at) on table public.messages from public, anon, authenticated;
grant insert (
  recipient,
  post_id,
  body,
  attachment_path,
  attachment_name,
  attachment_type,
  attachment_size,
  attachment_duration,
  reply_to
) on table public.messages to authenticated;

do $$
declare
  message_id_sequence text;
begin
  message_id_sequence := pg_get_serial_sequence('public.messages', 'id');
  if message_id_sequence is not null then
    execute format('revoke all on sequence %s from public, anon, authenticated', message_id_sequence);
    execute format('grant usage on sequence %s to authenticated', message_id_sequence);
  end if;
end
$$;

alter table public.messages enable row level security;

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'messages'
      and cmd in ('SELECT', 'INSERT', 'ALL')
  loop
    execute format('drop policy %I on public.messages', existing_policy.policyname);
  end loop;
end
$$;

create policy "accepted collaborators can read chat messages"
  on public.messages for select
  to authenticated
  using (
    auth.uid()::text in (sender::text, recipient::text)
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

create policy "accepted collaborators can send chat messages"
  on public.messages for insert
  to authenticated
  with check (
    sender::text = auth.uid()::text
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

insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-media', 'chat-media', false, 20971520)
on conflict (id) do update
  set public = false,
      file_size_limit = 20971520,
      allowed_mime_types = array[
        'image/jpeg', 'image/png', 'image/gif', 'image/webp',
        'video/mp4', 'video/webm', 'video/quicktime',
        'audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/x-m4a',
        'application/pdf', 'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'text/plain', 'text/csv', 'application/rtf', 'text/rtf'
      ];

drop policy if exists "chat media participants can read" on storage.objects;
create policy "chat media participants can read"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'chat-media'
    and (
      split_part(name, '/', 1) = auth.uid()::text
      or split_part(name, '/', 2) = auth.uid()::text
    )
    and exists (
      select 1
      from public.requests r
      join public.posts p on p.id = r.post_id
      where r.status = 'accepted'
        and (
          (r.from_user::text = split_part(name, '/', 1) and p.author::text = split_part(name, '/', 2))
          or (p.author::text = split_part(name, '/', 1) and r.from_user::text = split_part(name, '/', 2))
        )
    )
  );

drop policy if exists "chat participants can upload media" on storage.objects;
create policy "chat participants can upload media"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'chat-media'
    and split_part(name, '/', 1) = auth.uid()::text
    and exists (
      select 1
      from public.requests r
      join public.posts p on p.id = r.post_id
      where r.status = 'accepted'
        and (
          (r.from_user::text = auth.uid()::text and p.author::text = split_part(name, '/', 2))
          or (p.author::text = auth.uid()::text and r.from_user::text = split_part(name, '/', 2))
        )
    )
  );

drop policy if exists "chat participants can remove own media" on storage.objects;
create policy "chat participants can remove own media"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'chat-media'
    and split_part(name, '/', 1) = auth.uid()::text
  );
