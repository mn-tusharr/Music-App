alter table public.messages
  add column if not exists attachment_waveform smallint[];

grant insert (attachment_waveform) on table public.messages to authenticated;

notify pgrst, 'reload schema';
