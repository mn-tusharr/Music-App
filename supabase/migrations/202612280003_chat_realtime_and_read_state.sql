do $$
declare
  read_column_exists boolean;
begin
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'messages' and column_name = 'read_at'
  ) into read_column_exists;
  if not read_column_exists then
    alter table public.messages add column read_at timestamptz;
    update public.messages set read_at = coalesce(created_at::timestamptz, now());
  end if;
end
$$;

revoke update on table public.messages from public, anon, authenticated;
revoke update (read_at) on table public.messages from public, anon, authenticated;
grant update (read_at) on table public.messages to authenticated;

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'messages'
      and cmd in ('UPDATE', 'ALL')
  loop
    execute format('drop policy %I on public.messages', existing_policy.policyname);
  end loop;
end
$$;

create policy "recipients can mark accepted chat messages read"
  on public.messages for update
  to authenticated
  using (
    recipient::text = auth.uid()::text
    and read_at is null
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
  )
  with check (
    recipient::text = auth.uid()::text
    and read_at is not null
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

create or replace function public.set_message_read_time()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.read_at is null and new.read_at is not null then
    new.read_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists set_message_read_time on public.messages;
create trigger set_message_read_time
  before update of read_at on public.messages
  for each row execute function public.set_message_read_time();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
    ) then
      execute 'alter publication supabase_realtime add table public.messages';
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'requests'
    ) then
      execute 'alter publication supabase_realtime add table public.requests';
    end if;
  end if;
end
$$;
