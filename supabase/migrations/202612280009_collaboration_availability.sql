alter table public.profiles
  add column if not exists is_open_to_collaborate boolean not null default true;

grant update (is_open_to_collaborate) on table public.profiles to authenticated;

create or replace function public.submit_collaboration_request(p_post_id bigint, p_accept_terms boolean, p_terms_version text)
returns void
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  post_author text;
  creator_is_open boolean;
begin
  if auth.uid() is null then
    raise exception 'Sign in to request a collaboration.';
  end if;
  if p_accept_terms is distinct from true or p_terms_version is distinct from 'half-song-v1' then
    raise exception 'Review and accept the current collaboration terms before sending a request.';
  end if;

  select p.author::text, coalesce(profile.is_open_to_collaborate, true)
    into post_author, creator_is_open
  from public.posts p
  join public.profiles profile on profile.id = p.author
  where p.id = p_post_id;

  if post_author is null then
    raise exception 'This post could not be found.';
  end if;
  if post_author = auth.uid()::text then
    raise exception 'You cannot request a collaboration on your own post.';
  end if;
  if not creator_is_open then
    raise exception 'This creator has paused new collaboration requests.';
  end if;
  if private.user_pair_is_blocked(auth.uid()::text, post_author) then
    raise exception 'This collaboration is unavailable.';
  end if;

  insert into public.requests (
    post_id, from_user, status, agreement_version, agreement_terms, from_terms_accepted_at
  ) values (
    p_post_id,
    auth.uid(),
    'pending',
    'half-song-v1',
    E'Both collaborators own an equal share of new work created together.\nBoth collaborators are credited wherever the collaboration is shared.\nNeither collaborator may publish, release, license, or monetize the collaboration without the other collaborator’s written agreement.\nEach person keeps ownership of work they created before this collaboration.',
    now()
  );
end;
$$;

revoke all on function public.submit_collaboration_request(bigint, boolean, text) from public, anon;
grant execute on function public.submit_collaboration_request(bigint, boolean, text) to authenticated;

notify pgrst, 'reload schema';
