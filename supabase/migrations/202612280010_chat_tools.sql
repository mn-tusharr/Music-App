alter table public.messages
  add column if not exists edited_at timestamptz,
  add column if not exists deleted_at timestamptz;

create table if not exists public.message_reactions (
  message_id bigint not null references public.messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '😮', '🙏', '🔥')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

alter table public.message_reactions enable row level security;
revoke all on public.message_reactions from public, anon, authenticated;
grant select on public.message_reactions to authenticated;

drop policy if exists "chat participants can read message reactions" on public.message_reactions;
create policy "chat participants can read message reactions"
  on public.message_reactions for select to authenticated
  using (
    exists (
      select 1 from public.messages m
      join public.requests r on r.post_id = m.post_id
      join public.posts p on p.id = r.post_id
      where m.id = message_reactions.message_id
        and auth.uid()::text in (m.sender::text, m.recipient::text)
        and r.status = 'accepted'
        and (
          (r.from_user::text = m.sender::text and p.author::text = m.recipient::text)
          or (p.author::text = m.sender::text and r.from_user::text = m.recipient::text)
        )
        and not private.user_pair_is_blocked(m.sender::text, m.recipient::text)
    )
  );

create or replace function public.toggle_message_reaction(p_message_id bigint, p_emoji text)
returns void
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  chat_message public.messages%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in to react to messages.'; end if;
  if p_emoji not in ('👍', '❤️', '😂', '😮', '🙏', '🔥') then raise exception 'Choose a supported reaction.'; end if;
  select * into chat_message from public.messages where id = p_message_id;
  if not found or auth.uid()::text not in (chat_message.sender::text, chat_message.recipient::text) then
    raise exception 'This message is unavailable.';
  end if;
  if chat_message.deleted_at is not null or private.user_pair_is_blocked(chat_message.sender::text, chat_message.recipient::text) then
    raise exception 'This message is unavailable.';
  end if;
  if not exists (
    select 1 from public.requests r join public.posts p on p.id = r.post_id
    where r.post_id = chat_message.post_id and r.status = 'accepted'
      and ((r.from_user::text = chat_message.sender::text and p.author::text = chat_message.recipient::text)
        or (p.author::text = chat_message.sender::text and r.from_user::text = chat_message.recipient::text))
  ) then raise exception 'This conversation is no longer available.'; end if;

  if exists (select 1 from public.message_reactions where message_id = p_message_id and user_id = auth.uid() and emoji = p_emoji) then
    delete from public.message_reactions where message_id = p_message_id and user_id = auth.uid() and emoji = p_emoji;
  else
    delete from public.message_reactions where message_id = p_message_id and user_id = auth.uid();
    insert into public.message_reactions (message_id, user_id, emoji) values (p_message_id, auth.uid(), p_emoji);
  end if;
end;
$$;

create or replace function public.edit_chat_message(p_message_id bigint, p_body text)
returns void
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  chat_message public.messages%rowtype;
  clean_body text := trim(coalesce(p_body, ''));
begin
  if auth.uid() is null then raise exception 'Sign in to edit messages.'; end if;
  if clean_body = '' or char_length(clean_body) > 1000 then raise exception 'Messages must contain 1 to 1000 characters.'; end if;
  select * into chat_message from public.messages where id = p_message_id for update;
  if not found or chat_message.sender::text <> auth.uid()::text then raise exception 'You can edit only your own messages.'; end if;
  if chat_message.deleted_at is not null or chat_message.attachment_path is not null then raise exception 'Only active text messages can be edited.'; end if;
  if chat_message.created_at < now() - interval '15 minutes' then raise exception 'Messages can only be edited for 15 minutes after sending.'; end if;
  if private.user_pair_is_blocked(chat_message.sender::text, chat_message.recipient::text) then raise exception 'This conversation is unavailable.'; end if;
  if not exists (
    select 1 from public.requests r join public.posts p on p.id = r.post_id
    where r.post_id = chat_message.post_id and r.status = 'accepted'
      and ((r.from_user::text = chat_message.sender::text and p.author::text = chat_message.recipient::text)
        or (p.author::text = chat_message.sender::text and r.from_user::text = chat_message.recipient::text))
  ) then raise exception 'This conversation is no longer available.'; end if;
  update public.messages set body = clean_body, edited_at = now() where id = p_message_id;
end;
$$;

create or replace function public.delete_chat_message(p_message_id bigint)
returns text
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  chat_message public.messages%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in to delete messages.'; end if;
  select * into chat_message from public.messages where id = p_message_id for update;
  if not found or chat_message.sender::text <> auth.uid()::text then raise exception 'You can delete only your own messages.'; end if;
  if chat_message.deleted_at is not null then return null; end if;
  if private.user_pair_is_blocked(chat_message.sender::text, chat_message.recipient::text) then raise exception 'This conversation is unavailable.'; end if;
  if not exists (
    select 1 from public.requests r join public.posts p on p.id = r.post_id
    where r.post_id = chat_message.post_id and r.status = 'accepted'
      and ((r.from_user::text = chat_message.sender::text and p.author::text = chat_message.recipient::text)
        or (p.author::text = chat_message.sender::text and r.from_user::text = chat_message.recipient::text))
  ) then raise exception 'This conversation is no longer available.'; end if;

  delete from public.message_reactions where message_id = p_message_id;
  update public.messages
    set body = 'This message was deleted',
        attachment_path = null,
        attachment_name = null,
        attachment_type = null,
        attachment_size = null,
        attachment_duration = null,
        reply_to = null,
        deleted_at = now()
  where id = p_message_id;
  return chat_message.attachment_path;
end;
$$;

revoke all on function public.toggle_message_reaction(bigint, text) from public, anon;
revoke all on function public.edit_chat_message(bigint, text) from public, anon;
revoke all on function public.delete_chat_message(bigint) from public, anon;
grant execute on function public.toggle_message_reaction(bigint, text) to authenticated;
grant execute on function public.edit_chat_message(bigint, text) to authenticated;
grant execute on function public.delete_chat_message(bigint) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_reactions'
    ) then
    execute 'alter publication supabase_realtime add table public.message_reactions';
  end if;
end
$$;

notify pgrst, 'reload schema';
