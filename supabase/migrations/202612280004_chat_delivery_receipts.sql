do $$
declare
  read_column_exists boolean;
  delivered_column_exists boolean;
begin
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'messages' and column_name = 'read_at'
  ) into read_column_exists;
  if not read_column_exists then
    alter table public.messages add column read_at timestamptz;
    update public.messages set read_at = coalesce(created_at::timestamptz, now());
  end if;
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'messages' and column_name = 'delivered_at'
  ) into delivered_column_exists;
  if not delivered_column_exists then
    alter table public.messages add column delivered_at timestamptz;
    update public.messages set delivered_at = coalesce(created_at::timestamptz, now());
  end if;
end
$$;

revoke update on table public.messages from public, anon, authenticated;
revoke update (read_at, delivered_at) on table public.messages from public, anon, authenticated;
grant update (read_at, delivered_at) on table public.messages to authenticated;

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

create policy "recipients can mark accepted messages delivered"
  on public.messages for update
  to authenticated
  using (
    recipient::text = auth.uid()::text
    and delivered_at is null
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
    and delivered_at is not null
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

create policy "recipients can mark accepted messages read"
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
    and delivered_at is not null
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

create or replace function public.set_message_receipt_times()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.delivered_at is null and new.delivered_at is not null then
    new.delivered_at := now();
  end if;
  if old.read_at is null and new.read_at is not null then
    if new.delivered_at is null then
      new.delivered_at := now();
    end if;
    new.read_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists set_message_read_time on public.messages;
drop trigger if exists set_message_receipt_times on public.messages;
create trigger set_message_receipt_times
  before update of read_at, delivered_at on public.messages
  for each row execute function public.set_message_receipt_times();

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
