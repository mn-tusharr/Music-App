# Chat media migration

Before chat attachments or replies can be saved, apply `migrations/202612280001_chat_media_and_replies.sql` once in the Supabase Dashboard:

1. Open the project’s **SQL Editor**.
2. Create a new query and paste the migration file contents.
3. Run the query.

The migration adds attachment, audio duration, and reply fields to `public.messages`. Authenticated clients can insert only message content fields; `id` and `created_at` remain database controlled, and the migration replaces existing message SELECT/INSERT policies with one collaborator policy for each operation. The private `chat-media` bucket is limited to 20 MB and an allowlist of image, video, audio, PDF, Office, and text MIME types.

If this migration was already applied, run the full SQL file again after updating the app. It is written to be rerunnable and updates the existing bucket and message policies.

## Audio post uploads

Run `migrations/202612280002_audio_post_upload_limits.sql` in the Supabase SQL Editor to set the `audio` bucket limit to 10 MB and allow only the audio MIME types accepted by the post form. The form also checks file size and type before upload. If saving a post or its body fails, the app removes the uploaded audio; if cleanup itself fails, the error is shown so the leftover file can be addressed.

## Chat live updates and unread state

Run `migrations/202612280003_chat_realtime_and_read_state.sql` in the Supabase SQL Editor. It adds `messages.read_at`, grants recipients permission to mark only their incoming accepted-collaboration messages as read, and enables `messages` and `requests` in the `supabase_realtime` publication. Existing messages are marked read once so enabling unread counts does not flag the entire history.

Run `migrations/202612280004_chat_delivery_receipts.sql` to add recipient-controlled delivery receipts. It backfills existing messages as delivered once, then lets the recipient mark incoming messages delivered or read; the database sets both receipt times.

## Recorded collaboration terms

Run `migrations/202612280005_collaboration_agreements.sql` to store the agreement text/version and a database timestamp for each collaborator’s acceptance. New requests record the requester’s acceptance only after they review and check the terms. The post owner must review and accept separately; the request becomes accepted and chat becomes available only after both timestamps exist. Database functions own request creation, acceptance, and decline so clients cannot set agreement timestamps or mark a request accepted directly. Existing accepted requests are reopened as pending because no prior consent record exists; both people must accept the terms once before those chats reopen.

## Account and user safety

Run `migrations/202612280006_user_safety_controls.sql` after the collaboration agreement migration. It adds user-controlled blocks and conversation mutes, server-validated content reports, and RLS checks that stop blocked pairs from reading or sending chat messages or accessing chat media. The app hides locally blocked profiles/posts/chats and excludes muted chats from unread badges. Reports are stored privately for later moderation review; the client can only submit a report and read its own reports. The login screen also supports resend-confirmation guidance, account recovery, and specific sign-in error messages.

## Creator portfolios

Run `migrations/202612280007_creator_portfolios.sql` to add structured profile tags for skills and craft, instruments, genres, collaboration preferences, and up to six linked work examples. Creators can edit these from their profile; saved details and examples appear on their public profile. Work examples store a title, HTTP(S) link, and optional description.

Run `migrations/202612280008_profile_update_permissions.sql` after migration 007. It grants authenticated users update access to the profile fields used by the editor and adds an owner-only RLS update policy. This also fixes profile-save permission errors on projects where the original profile table grants were restricted.

Run `migrations/202612280009_collaboration_availability.sql` after migration 008. It adds the creator-controlled open/paused status and makes the collaboration request function enforce it. Existing profiles start open to preserve the app’s current request behavior; creators can pause new requests from Edit profile. The migration asks PostgREST to reload its schema cache after applying the new profile column.

## Chat tools

Run `migrations/202612280010_chat_tools.sql` after migration 006. It adds realtime reactions and server-validated edit/delete functions. Text messages can be edited for 15 minutes; sent messages can be deleted by their author, with attached files removed after deletion. The chat UI supports conversation search, visible sent/delivered/seen labels, and local previews for selected media before upload. Voice recordings are also previewed before sending.
