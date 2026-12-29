-- Safe to run again.
alter table public.posts add column if not exists looking_for text
  check (char_length(looking_for) <= 140);
grant insert (looking_for) on public.posts to authenticated;

-- SECURITY: a post can only unlock audio from its own author's folder.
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
    where split_part(p_path, '/', 1) = p.author::text
    and (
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

update storage.buckets set allowed_mime_types = array[
  'image/jpeg','image/png','image/gif','image/webp',
  'video/mp4','video/webm','video/quicktime',
  'audio/webm','audio/mp4','audio/ogg','audio/mpeg','audio/wav','audio/x-wav','audio/x-m4a',
  'application/pdf','application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain','text/csv','application/rtf','text/rtf'
] where id = 'chat-media';

notify pgrst, 'reload schema';
