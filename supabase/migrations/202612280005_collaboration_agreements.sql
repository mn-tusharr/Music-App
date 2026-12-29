alter table public.requests
  add column if not exists agreement_version text,
  add column if not exists agreement_terms text,
  add column if not exists from_terms_accepted_at timestamptz,
  add column if not exists to_terms_accepted_at timestamptz;

-- Earlier accepted requests did not record consent. Reopen them so both people
-- can review and explicitly accept the saved agreement before using chat.
update public.requests
set status = 'pending',
    agreement_version = 'half-song-v1',
    agreement_terms = E'Both collaborators own an equal share of new work created together.\nBoth collaborators are credited wherever the collaboration is shared.\nNeither collaborator may publish, release, license, or monetize the collaboration without the other collaborator’s written agreement.\nEach person keeps ownership of work they created before this collaboration.',
    from_terms_accepted_at = null,
    to_terms_accepted_at = null
where status = 'accepted';

update public.requests
set agreement_version = coalesce(agreement_version, 'half-song-v1'),
    agreement_terms = coalesce(agreement_terms, E'Both collaborators own an equal share of new work created together.\nBoth collaborators are credited wherever the collaboration is shared.\nNeither collaborator may publish, release, license, or monetize the collaboration without the other collaborator’s written agreement.\nEach person keeps ownership of work they created before this collaboration.')
where agreement_version is null or agreement_terms is null;

alter table public.requests
  alter column agreement_version set not null,
  alter column agreement_terms set not null;

alter table public.requests drop constraint if exists requests_accepted_requires_bilateral_terms;
alter table public.requests add constraint requests_accepted_requires_bilateral_terms
  check (status <> 'accepted' or (from_terms_accepted_at is not null and to_terms_accepted_at is not null));

create or replace function public.submit_collaboration_request(p_post_id bigint, p_accept_terms boolean, p_terms_version text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  post_author text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to request a collaboration.';
  end if;
  if p_accept_terms is distinct from true or p_terms_version is distinct from 'half-song-v1' then
    raise exception 'Review and accept the current collaboration terms before sending a request.';
  end if;

  select author::text into post_author from public.posts where id = p_post_id;
  if post_author is null then
    raise exception 'This post could not be found.';
  end if;
  if post_author = auth.uid()::text then
    raise exception 'You cannot request a collaboration on your own post.';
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

create or replace function public.accept_collaboration_terms(p_request_id bigint, p_accept_terms boolean, p_terms_version text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  collaboration public.requests%rowtype;
  post_author text;
  current_user_id text := auth.uid()::text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to accept the collaboration terms.';
  end if;
  if p_accept_terms is distinct from true then
    raise exception 'Confirm that you reviewed and accept the collaboration terms.';
  end if;

  select r.* into collaboration
  from public.requests r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception 'This collaboration request could not be found.';
  end if;
  if collaboration.status <> 'pending' then
    raise exception 'This request is no longer waiting for acceptance.';
  end if;
  if collaboration.agreement_version <> 'half-song-v1' or p_terms_version is distinct from collaboration.agreement_version then
    raise exception 'These terms have changed. Refresh the request and review the latest version.';
  end if;

  select author::text into post_author from public.posts where id = collaboration.post_id;
  if collaboration.from_user::text = current_user_id then
    update public.requests
    set from_terms_accepted_at = coalesce(from_terms_accepted_at, now()),
        status = case when to_terms_accepted_at is not null then 'accepted' else 'pending' end
    where id = p_request_id;
  elsif post_author = current_user_id then
    update public.requests
    set to_terms_accepted_at = coalesce(to_terms_accepted_at, now()),
        status = case when from_terms_accepted_at is not null then 'accepted' else 'pending' end
    where id = p_request_id;
  else
    raise exception 'Only the two collaborators can accept these terms.';
  end if;
end;
$$;

create or replace function public.decline_collaboration_request(p_request_id bigint)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  post_author text;
  request_status text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to respond to a collaboration request.';
  end if;

  select p.author::text, r.status into post_author, request_status
  from public.requests r
  join public.posts p on p.id = r.post_id
  where r.id = p_request_id
  for update of r;

  if not found then
    raise exception 'This collaboration request could not be found.';
  end if;
  if post_author <> auth.uid()::text then
    raise exception 'Only the post owner can decline this request.';
  end if;
  if request_status <> 'pending' then
    raise exception 'This request is no longer waiting for a response.';
  end if;

  update public.requests set status = 'declined' where id = p_request_id;
end;
$$;

revoke insert, update on public.requests from public, anon, authenticated;
revoke all on function public.submit_collaboration_request(bigint, boolean, text) from public, anon;
revoke all on function public.accept_collaboration_terms(bigint, boolean, text) from public, anon;
revoke all on function public.decline_collaboration_request(bigint) from public, anon;
grant execute on function public.submit_collaboration_request(bigint, boolean, text) to authenticated;
grant execute on function public.accept_collaboration_terms(bigint, boolean, text) to authenticated;
grant execute on function public.decline_collaboration_request(bigint) to authenticated;
