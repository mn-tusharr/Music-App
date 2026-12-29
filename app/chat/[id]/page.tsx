"use client";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { type MouseEvent, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import AudioPlayer from "../../AudioPlayer";
import SafetyControls, { ReportContentButton } from "../../SafetyControls";
import { supabase } from "../../../lib/supabase";

const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const ATTACHMENT_MIMES_BY_EXTENSION: Record<string, string[]> = {
  jpg: ["image/jpeg"], jpeg: ["image/jpeg"], png: ["image/png"], gif: ["image/gif"], webp: ["image/webp"],
  mp4: ["video/mp4", "audio/mp4"], webm: ["video/webm", "audio/webm"], mov: ["video/quicktime"],
  m4a: ["audio/mp4", "audio/x-m4a"], ogg: ["audio/ogg"], mp3: ["audio/mpeg"], wav: ["audio/wav", "audio/x-wav"],
  pdf: ["application/pdf"], doc: ["application/msword"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  xls: ["application/vnd.ms-excel"], xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ppt: ["application/vnd.ms-powerpoint"], pptx: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  txt: ["text/plain"], csv: ["text/csv", "text/plain"], rtf: ["application/rtf", "text/rtf"],
};

function supportedAttachmentType(file: File) {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const allowedMimes = ATTACHMENT_MIMES_BY_EXTENSION[extension];
  if (!allowedMimes) return null;
  if (file.type && file.type !== "application/octet-stream" && !allowedMimes.includes(file.type.toLowerCase())) return null;
  return file.type && allowedMimes.includes(file.type.toLowerCase()) ? file.type.toLowerCase() : allowedMimes[0];
}

type ChatMessage = {
  id?: string | number;
  sender?: string;
  recipient?: string;
  post_id?: number;
  body?: string | null;
  attachment_path?: string | null;
  attachment_name?: string | null;
  attachment_type?: string | null;
  attachment_size?: number | null;
  attachment_duration?: number | null;
  attachment_waveform?: number[] | null;
  reply_to?: string | null;
  created_at?: string | null;
  delivered_at?: string | null;
  read_at?: string | null;
  edited_at?: string | null;
  deleted_at?: string | null;
};

type MessageReaction = { message_id: number; user_id: string; emoji: string; created_at?: string };

type Collaboration = { post_id: number; from_user: string; posts?: { type: string; preview: string; author: string } | { type: string; preview: string; author: string }[] | null };

function formatTime(value: number) {
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

function summarizeVoiceWaveform(samples: number[], bars = 56) {
  if (!samples.length) return [];
  const values = Array.from({ length: bars }, (_, index) => {
    const from = Math.floor(index * samples.length / bars);
    const to = Math.max(from + 1, Math.floor((index + 1) * samples.length / bars));
    let peak = 0;
    for (let sample = from; sample < Math.min(to, samples.length); sample += 1) peak = Math.max(peak, samples[sample]);
    return peak;
  });
  const max = Math.max(...values, 0.0001);
  return values.map(value => Math.max(2, Math.round(2 + Math.pow(value / max, 0.72) * 16)));
}

function messageFallback(message: ChatMessage) {
  if (!message.attachment_path) return "";
  if (message.attachment_type?.startsWith("audio/")) return "Voice message";
  if (message.attachment_type?.startsWith("image/")) return "Photo";
  if (message.attachment_type?.startsWith("video/")) return "Video";
  return "Document";
}

function messageSummary(message: ChatMessage) {
  const body = String(message.body ?? "").trim();
  if (body && body !== "Attachment" && body !== messageFallback(message)) return body;
  return message.attachment_name || messageFallback(message) || "Message";
}

function Chat() {
  const { id } = useParams<{ id: string }>();
  const query = useSearchParams();
  const [list, setList] = useState<ChatMessage[]>([]);
  const [works, setWorks] = useState<Collaboration[]>([]);
  const [work, setWork] = useState(query.get("post") ?? "");
  const [me, setMe] = useState("");
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [peer, setPeer] = useState("Your collaborator");
  const [peerAvatar, setPeerAvatar] = useState("");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingAudioDuration, setPendingAudioDuration] = useState(0);
  const [pendingWaveform, setPendingWaveform] = useState<number[] | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [reactions, setReactions] = useState<MessageReaction[]>([]);
  const [reactionPickerFor, setReactionPickerFor] = useState<number | null>(null);
  const [reactionPickerOpensUp, setReactionPickerOpensUp] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ messageId: number; x: number; y: number } | null>(null);
  const [reportOpenRequest, setReportOpenRequest] = useState<{ messageId: number; token: number } | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState("");
  const mediaUrlCache = useRef<Record<string, string>>({});
  const messageIdsRef = useRef<Set<number>>(new Set());
  const threadRef = useRef<HTMLElement>(null);
  const hasInitialScrolled = useRef(false);
  const loadBusy = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelRecordingRef = useRef(false);
  const recordingStartedAt = useRef(0);
  const waveformSamplesRef = useRef<number[]>([]);
  const waveformTimerRef = useRef<number | null>(null);
  const waveformContextRef = useRef<AudioContext | null>(null);
  const reportRequestToken = useRef(0);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const documentInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLInputElement>(null);

  async function load() {
    if (loadBusy.current) return;
    loadBusy.current = true;
    try {
      const s = await supabase.auth.getSession();
      if (!s.data.session) { setMsg("Log in from the home page first."); return; }
      const uid = s.data.session.user.id;
      setMe(uid);
      const block = await supabase.from("user_blocks").select("blocked_id").eq("blocker_id", uid).eq("blocked_id", id).maybeSingle();
      if (block.error) { setMsg(block.error.message); return; }
      if (block.data) {
        setBlockedByMe(true);
        setWorks([]);
        setList([]);
        return;
      }
      setBlockedByMe(false);
      const r = await supabase.from("requests").select("post_id, from_user, posts(type, preview, author)").eq("status", "accepted");
      const mine = ((r.data ?? []) as Collaboration[]).filter(x => {
        const post = Array.isArray(x.posts) ? x.posts[0] : x.posts;
        return (x.from_user === uid && post?.author === id) || (x.from_user === id && post?.author === uid);
      });
      setWorks(mine);
      setWork(w => w || String(mine[0]?.post_id ?? ""));
      const result = await supabase.from("messages").select("*")
        .or(`and(sender.eq.${uid},recipient.eq.${id}),and(sender.eq.${id},recipient.eq.${uid})`)
        .order("id");
      if (result.error) { setMsg(result.error.message); return; }
      const messages = (result.data ?? []) as ChatMessage[];
      messageIdsRef.current = new Set(messages.map(message => Number(message.id)));
      setList(messages);
      await refreshReactions(messages.map(message => Number(message.id)).filter(Number.isFinite));
      void markRead(uid);
      const missingPaths = [...new Set(messages.map(item => item.attachment_path).filter((path): path is string => Boolean(path && !mediaUrlCache.current[path])))];
      if (missingPaths.length) {
        const signed = await supabase.storage.from("chat-media").createSignedUrls(missingPaths, 3600);
        for (const item of signed.data ?? []) {
          if (item.path && item.signedUrl) mediaUrlCache.current[item.path] = item.signedUrl;
        }
        setMediaUrls({ ...mediaUrlCache.current });
      }
    } finally {
      loadBusy.current = false;
    }
  }

  async function appendRealtimeMessage(record: ChatMessage) {
    if (record.id === undefined) return;
    messageIdsRef.current.add(Number(record.id));
    setList(current => {
      const existing = current.some(message => String(message.id) === String(record.id));
      const next = existing
        ? current.map(message => String(message.id) === String(record.id) ? { ...message, ...record } : message)
        : [...current, record];
      return next.sort((a, b) => Number(a.id) - Number(b.id));
    });
    const path = record.attachment_path;
    if (path && !mediaUrlCache.current[path]) {
      const signed = await supabase.storage.from("chat-media").createSignedUrl(path, 3600);
      if (signed.data?.signedUrl) {
        mediaUrlCache.current[path] = signed.data.signedUrl;
        setMediaUrls(current => ({ ...current, [path]: signed.data.signedUrl }));
      }
    }
  }

  async function markRead(uid: string) {
    const { error } = await supabase.from("messages")
      .update({ read_at: new Date().toISOString() })
      .eq("recipient", uid)
      .eq("sender", id)
      .is("read_at", null);
    if (error) setMsg(`Couldn’t update read status. ${error.message}`);
  }

  async function refreshReactions(messageIds: number[]) {
    if (!messageIds.length) { setReactions([]); return; }
    const { data, error } = await supabase.from("message_reactions").select("message_id, user_id, emoji, created_at").in("message_id", messageIds);
    if (!error) setReactions((data ?? []) as MessageReaction[]);
  }

  useEffect(() => {
    if (!pendingFile) { setPendingPreviewUrl(""); return; }
    const url = URL.createObjectURL(pendingFile);
    setPendingPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [pendingFile]);

  useEffect(() => {
    if (searchQuery) threadRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, [searchQuery]);

  useEffect(() => {
    if (!contextMenu) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setContextMenu(null); };
    const closeOnScroll = () => setContextMenu(null);
    document.addEventListener("keydown", closeOnEscape);
    threadRef.current?.addEventListener("scroll", closeOnScroll);
    window.addEventListener("resize", closeOnScroll);
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      threadRef.current?.removeEventListener("scroll", closeOnScroll);
      window.removeEventListener("resize", closeOnScroll);
    };
  }, [contextMenu]);

  useEffect(() => {
    const thread = threadRef.current;
    if (!thread || !list.length) return;
    const behavior: ScrollBehavior = hasInitialScrolled.current ? "smooth" : "auto";
    requestAnimationFrame(() => thread.scrollTo({ top: thread.scrollHeight, behavior }));
    hasInitialScrolled.current = true;
  }, [list.length]);

  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    hasInitialScrolled.current = false;
    setList([]);
    setReactions([]);
    setSearchOpen(false);
    setSearchQuery("");
    messageIdsRef.current = new Set();
    async function connect() {
      const session = await supabase.auth.getSession();
      const uid = session.data.session?.user.id;
      if (!uid || !active) return;
      channel = supabase.channel(`chat:${uid}:${id}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `recipient=eq.${uid}` }, payload => {
          const record = payload.new as ChatMessage;
          if (String(record.sender) !== String(id)) return;
          void appendRealtimeMessage(record);
          void markRead(uid);
        })
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `recipient=eq.${id}` }, payload => { void appendRealtimeMessage(payload.new as ChatMessage); })
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages" }, payload => {
          const record = payload.new as ChatMessage;
          const isConversationMessage = (String(record.sender) === uid && String(record.recipient) === String(id))
            || (String(record.sender) === String(id) && String(record.recipient) === uid);
          if (isConversationMessage) void appendRealtimeMessage(record);
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "message_reactions" }, payload => {
          if (payload.eventType === "INSERT") {
            const reaction = payload.new as MessageReaction;
            if (!messageIdsRef.current.has(Number(reaction.message_id))) return;
            setReactions(current => current.some(item => item.message_id === reaction.message_id && item.user_id === reaction.user_id)
              ? current.map(item => item.message_id === reaction.message_id && item.user_id === reaction.user_id ? reaction : item)
              : [...current, reaction]);
          } else if (payload.eventType === "DELETE") {
            const reaction = payload.old as MessageReaction;
            setReactions(current => current.filter(item => !(item.message_id === Number(reaction.message_id) && item.user_id === reaction.user_id)));
          }
        })
        .subscribe(status => {
          if (status === "CHANNEL_ERROR" && active) setMsg("Live chat connection failed. Refresh this page to reconnect.");
        });
      void load();
    }
    void connect();
    return () => {
      active = false;
      if (channel) void supabase.removeChannel(channel);
    };
  }, [id]);

  useEffect(() => {
    supabase.from("profiles").select("name, avatar_path").eq("id", id).maybeSingle()
      .then(({ data }) => {
        if (data?.name) setPeer(data.name);
        setPeerAvatar(data?.avatar_path ? supabase.storage.from("avatars").getPublicUrl(data.avatar_path).data.publicUrl : "");
      });
  }, [id]);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setRecordingSeconds(value => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    if (waveformTimerRef.current !== null) window.clearInterval(waveformTimerRef.current);
    void waveformContextRef.current?.close();
  }, []);

  const label = (postId: number) => {
    const item = works.find(x => x.post_id === postId);
    const post = Array.isArray(item?.posts) ? item.posts[0] : item?.posts;
    return post ? `${post.type}: ${post.preview.slice(0, 30)}` : "Earlier message";
  };

  async function sendMessage(file: File | null, caption: string, replyId: string | number | null, durationHint = 0, waveformData: number[] | null = null) {
    const attachmentType = file ? supportedAttachmentType(file) : null;
    if (file && !attachmentType) {
      setMsg("That file type isn’t supported. Choose a photo, video, audio file, PDF, Office document, or text file.");
      return;
    }
    const body = caption.trim() || (attachmentType ? messageFallback({ attachment_path: "pending", attachment_type: attachmentType }) || "Attachment" : "");
    if ((!body && !file) || !work || busy) return;
    if (file && file.size > MAX_ATTACHMENT_BYTES) {
      setMsg("Choose a file smaller than 20 MB.");
      return;
    }
    setBusy(true);
    setMsg("");
    let path: string | null = null;
    if (file) {
      const safeName = file.name.replace(/[^\p{L}\p{N}._-]/gu, "_").slice(-100) || "attachment";
      path = `${me}/${id}/${crypto.randomUUID()}-${safeName}`;
      const upload = await supabase.storage.from("chat-media").upload(path, file, {
        cacheControl: "3600",
        contentType: attachmentType!,
        upsert: false,
      });
      if (upload.error) {
        setBusy(false);
        const uploadCode = "code" in upload.error && typeof upload.error.code === "string" ? upload.error.code : upload.error.statusCode;
        setMsg(uploadCode === "42501" || upload.error.status === 403 ? "This conversation is unavailable, so attachments can’t be sent." : `Couldn’t upload that file. ${upload.error.message}`);
        return;
      }
    }

    const result = await supabase.from("messages").insert({
      recipient: id,
      post_id: Number(work),
      body,
      attachment_path: path,
      attachment_name: file?.name ?? null,
      attachment_type: attachmentType,
      attachment_size: file?.size ?? null,
      attachment_duration: durationHint || null,
      attachment_waveform: attachmentType?.startsWith("audio/") ? waveformData : null,
      reply_to: replyId ? String(replyId) : null,
    });
    if (result.error) {
      if (path) await supabase.storage.from("chat-media").remove([path]);
      setMsg(result.error.code === "42501" ? "This conversation is unavailable, so messages can’t be sent." : `Couldn’t send that message. ${result.error.message}`);
    } else {
      setText("");
      setPendingFile(null);
      setPendingAudioDuration(0);
      setPendingWaveform(null);
      setReplyTo(null);
      composerRef.current?.focus();
      setMsg("");
      await load();
    }
    setBusy(false);
  }

  async function send() {
    await sendMessage(pendingFile, text, replyTo?.id ?? null, pendingAudioDuration, pendingWaveform);
  }

  function chooseFile(file: File | undefined) {
    setAttachmentsOpen(false);
    if (!file) return;
    if (file.size > MAX_ATTACHMENT_BYTES) return setMsg("Choose a file smaller than 20 MB.");
    if (!supportedAttachmentType(file)) return setMsg("That file type isn’t supported. Choose a photo, video, audio file, PDF, Office document, or text file.");
    setPendingFile(file);
    setPendingAudioDuration(0);
    setPendingWaveform(null);
    setMsg("");
    composerRef.current?.focus();
  }

  async function startVoiceRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMsg("Voice recording isn’t supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      waveformSamplesRef.current = [];
      try {
        const context = new AudioContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        context.createMediaStreamSource(stream).connect(analyser);
        waveformContextRef.current = context;
        await context.resume();
        const frame = new Float32Array(analyser.fftSize);
        waveformTimerRef.current = window.setInterval(() => {
          analyser.getFloatTimeDomainData(frame);
          let energy = 0;
          for (let index = 0; index < frame.length; index += 1) energy += frame[index] * frame[index];
          waveformSamplesRef.current.push(Math.sqrt(energy / frame.length));
        }, 35);
      } catch {
        waveformContextRef.current = null;
      }
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];
      cancelRecordingRef.current = false;
      recorder.ondataavailable = event => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onerror = () => setMsg("Recording stopped because of a microphone error.");
      recorder.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        streamRef.current = null;
        if (waveformTimerRef.current !== null) window.clearInterval(waveformTimerRef.current);
        waveformTimerRef.current = null;
        void waveformContextRef.current?.close();
        waveformContextRef.current = null;
        setRecording(false);
        if (cancelRecordingRef.current || !chunksRef.current.length) {
          waveformSamplesRef.current = [];
          setPendingWaveform(null);
          return;
        }
        const type = recorder.mimeType || "audio/webm";
        const extension = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        const voiceNote = new File(chunksRef.current, `voice-message-${Date.now()}.${extension}`, { type });
        const durationHint = Math.max(1, Math.round((Date.now() - recordingStartedAt.current) / 1000));
        setPendingFile(voiceNote);
        setPendingAudioDuration(durationHint);
        setPendingWaveform(summarizeVoiceWaveform(waveformSamplesRef.current));
        waveformSamplesRef.current = [];
        setText("");
        setMsg("");
      };
      recorder.start();
      recordingStartedAt.current = Date.now();
      setRecordingSeconds(0);
      setRecording(true);
      setMsg("");
    } catch {
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      if (waveformTimerRef.current !== null) window.clearInterval(waveformTimerRef.current);
      waveformTimerRef.current = null;
      void waveformContextRef.current?.close();
      waveformContextRef.current = null;
      setMsg("Allow microphone access to record a voice message.");
    }
  }

  function finishVoiceRecording(cancel: boolean) {
    cancelRecordingRef.current = cancel;
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }

  function reply(message: ChatMessage) {
    setReplyTo(message);
    composerRef.current?.focus();
  }

  function openMessageContextMenu(event: MouseEvent<HTMLElement>, message: ChatMessage) {
    event.preventDefault();
    if (message.deleted_at) return;
    const menuWidth = 252;
    const menuHeight = 290;
    setContextMenu({
      messageId: Number(message.id),
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth - 8)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - menuHeight - 8)),
    });
    setReactionPickerFor(null);
    setDeleteConfirmId(null);
  }

  async function copyMessage(message: ChatMessage) {
    try {
      await navigator.clipboard.writeText(messageSummary(message));
      setMsg("Message copied to clipboard.");
    } catch {
      setMsg("Couldn’t copy this message. Check clipboard permissions in your browser.");
    }
    setContextMenu(null);
  }

  async function toggleReaction(messageId: number, emoji: string) {
    const { error } = await supabase.rpc("toggle_message_reaction", { p_message_id: messageId, p_emoji: emoji });
    if (error) setMsg(error.message);
    else {
      setReactionPickerFor(null);
      await refreshReactions(list.map(message => Number(message.id)).filter(Number.isFinite));
    }
  }

  async function saveEdit(messageId: number) {
    const body = editDraft.trim();
    if (!body) return setMsg("A message can’t be empty.");
    const { error } = await supabase.rpc("edit_chat_message", { p_message_id: messageId, p_body: body });
    if (error) return setMsg(error.message);
    setList(current => current.map(message => Number(message.id) === messageId ? { ...message, body, edited_at: new Date().toISOString() } : message));
    setEditingMessageId(null);
    setEditDraft("");
    setMsg("");
  }

  async function deleteMessage(message: ChatMessage) {
    const messageId = Number(message.id);
    const { data: path, error } = await supabase.rpc("delete_chat_message", { p_message_id: messageId });
    if (error) return setMsg(error.message);
    let cleanupMessage = "";
    if (path) {
      const { error: cleanupError } = await supabase.storage.from("chat-media").remove([path]);
      if (cleanupError) cleanupMessage = `Message deleted, but its attachment cleanup failed: ${cleanupError.message}`;
    }
    setList(current => current.map(item => Number(item.id) === messageId ? { ...item, body: "This message was deleted", deleted_at: new Date().toISOString(), attachment_path: null, attachment_name: null, attachment_type: null, attachment_size: null, attachment_duration: null, attachment_waveform: null, reply_to: null } : item));
    setReactions(current => current.filter(item => item.message_id !== messageId));
    setMediaUrls(current => { const next = { ...current }; if (message.attachment_path) delete next[message.attachment_path]; return next; });
    if (message.attachment_path) delete mediaUrlCache.current[message.attachment_path];
    setDeleteConfirmId(null);
    setMsg(cleanupMessage);
  }

  function safetyBlockChanged(blocked: boolean) {
    setBlockedByMe(blocked);
    if (blocked) {
      setPendingFile(null);
      setPendingAudioDuration(0);
      setReplyTo(null);
      if (recorderRef.current?.state === "recording") finishVoiceRecording(true);
    } else void load();
  }

  function scrollToMessage(messageId: string | number) {
    document.getElementById(`message-${messageId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function attachmentPreview(message: ChatMessage) {
    const path = message.attachment_path;
    if (!path) return null;
    const src = mediaUrls[path];
    if (!src) return <div className="attachment-loading">Loading attachment…</div>;
    if (message.attachment_type?.startsWith("image/")) {
      return <a href={src} target="_blank" rel="noreferrer" className="chat-image-link"><img src={src} alt={message.attachment_name || "Shared photo"} loading="lazy" /></a>;
    }
    if (message.attachment_type?.startsWith("video/")) {
      return <video className="chat-video" controls playsInline preload="metadata" src={src} />;
    }
    if (message.attachment_type?.startsWith("audio/")) {
      return <AudioPlayer src={src} title={message.attachment_name?.startsWith("voice-message") ? "Voice message" : message.attachment_name || "Audio message"} compact durationHint={Number(message.attachment_duration) || 0} waveformData={message.attachment_waveform} />;
    }
    return <a className="chat-document" href={src} target="_blank" rel="noreferrer" download={message.attachment_name || true}>
      <span className="document-icon" aria-hidden="true">↓</span>
      <span><b>{message.attachment_name || "Shared document"}</b><small>{message.attachment_type || "Document"} · {Math.max(1, Math.round((message.attachment_size || 0) / 1024))} KB</small></span>
    </a>;
  }

  const visibleMessages = searchQuery.trim()
    ? list.filter(message => `${messageSummary(message)} ${label(Number(message.post_id))}`.toLocaleLowerCase().includes(searchQuery.trim().toLocaleLowerCase()))
    : list;
  const reactionChoices = ["👍", "❤️", "😂", "😮", "🙏", "🔥"];
  const pendingType = pendingFile ? supportedAttachmentType(pendingFile) ?? pendingFile.type : "";
  const contextMessage = contextMenu ? list.find(message => Number(message.id) === contextMenu.messageId) : undefined;
  const contextMessageIsMine = Boolean(contextMessage && contextMessage.sender === me);
  const contextMessageCanEdit = Boolean(contextMessageIsMine && contextMessage && !contextMessage.attachment_path && contextMessage.created_at && Date.now() - new Date(contextMessage.created_at).getTime() <= 15 * 60 * 1000);

  return (
    <main className="studio-page chat-page">
      <header className="chat-heading">
        <div className="chat-heading-partner">
          <Link href="/?tab=requests" className="chat-back" aria-label="Back to conversations">←</Link>
          {peerAvatar ? <img className="avatar chat-peer-avatar" src={peerAvatar} alt={`${peer} profile`} /> : <span className="avatar chat-peer-avatar">{peer[0]?.toUpperCase()}</span>}
          <div><p className="eyebrow">Studio conversation</p><h1>{peer}</h1></div>
        </div>
        <div className="chat-heading-tools"><button type="button" className={`chat-search-toggle ${searchOpen ? "is-active" : ""}`} aria-label={searchOpen ? "Close message search" : "Search messages"} aria-expanded={searchOpen} onClick={() => { setSearchOpen(value => !value); setSearchQuery(""); }}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.5"/><path d="m16 16 4.5 4.5"/></svg></button><span className="chat-session-badge"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 11h2l2-5 3 9 3-11 2 7h4" /></svg>{works.length} shared {works.length === 1 ? "project" : "projects"}</span><SafetyControls userId={me} peerId={id} peerName={peer} showMute onBlockedChange={safetyBlockChanged} /></div>
      </header>
      {searchOpen && <div className="chat-searchbar"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><input autoFocus type="search" aria-label="Search this conversation" placeholder="Search this conversation…" value={searchQuery} onChange={event => setSearchQuery(event.target.value)} onKeyDown={event => { if (event.key === "Escape") { setSearchQuery(""); setSearchOpen(false); } }} /><span>{searchQuery ? `${visibleMessages.length} of ${list.length}` : `${list.length} messages`}</span><button type="button" aria-label="Close search" onClick={() => { setSearchQuery(""); setSearchOpen(false); }}>×</button></div>}
      {blockedByMe ? <div className="safety-blocked-state"><span aria-hidden="true">⊘</span><h2>You blocked {peer}</h2><p>Messages and shared files are hidden. Unblock them from the safety menu to reopen this conversation.</p></div> : <>
      <section ref={threadRef} className="chat-thread" aria-label="Messages">
        {visibleMessages.map(message => {
          const repliedMessage = list.find(item => String(item.id) === String(message.reply_to));
          const fallback = messageFallback(message);
          const caption = message.body && message.body !== "Attachment" && message.body !== fallback ? message.body : "";
          const mine = message.sender === me;
          const messageId = Number(message.id);
          const isDeleted = Boolean(message.deleted_at);
          const messageReactions = reactions.filter(reaction => reaction.message_id === messageId);
          const groupedReactions = [...new Set(messageReactions.map(reaction => reaction.emoji))].map(emoji => ({ emoji, count: messageReactions.filter(reaction => reaction.emoji === emoji).length, mine: messageReactions.some(reaction => reaction.emoji === emoji && reaction.user_id === me) }));
          const canEdit = mine && !isDeleted && !message.attachment_path && Boolean(message.created_at) && Date.now() - new Date(message.created_at!).getTime() <= 15 * 60 * 1000;
          const replyButton = !isDeleted && <button type="button" className="message-reply-button" aria-label="Reply to message" title="Reply" onClick={() => reply(message)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5M4 9h9a7 7 0 0 1 7 7v3" /></svg></button>;
          return <div key={message.id} className={`chat-message-row ${mine ? "mine" : ""}`}>
            <div className={`chat-message-line ${mine ? "mine" : ""}`}>
            {mine && replyButton}
            <article id={`message-${message.id}`} className={`chat-message ${mine ? "mine" : ""}`} onContextMenu={event => openMessageContextMenu(event, message)}>
          {!isDeleted && message.reply_to && <button type="button" className="reply-quote" onClick={() => scrollToMessage(message.reply_to!)}><b>Replying to {repliedMessage?.sender === me ? "you" : peer}</b><span>{repliedMessage ? messageSummary(repliedMessage) : "Message unavailable"}</span></button>}
              {!isDeleted && <div className="chat-project-label"><span aria-hidden="true">♫</span><span>{label(Number(message.post_id))}</span></div>}
              {!isDeleted && message.attachment_path && attachmentPreview(message)}
              {editingMessageId === messageId && !isDeleted ? <form className="message-edit-form" onSubmit={event => { event.preventDefault(); void saveEdit(messageId); }}><textarea autoFocus maxLength={1000} rows={3} value={editDraft} onChange={event => setEditDraft(event.target.value)} /><div><button className="primary-action" type="submit">Save edit</button><button className="quiet-action" type="button" onClick={() => { setEditingMessageId(null); setEditDraft(""); }}>Cancel</button></div></form> : caption && !isDeleted && <p className="chat-message-text">{caption}</p>}
              {isDeleted && <p className="chat-message-deleted">This message was deleted</p>}
              <footer>
                <small>{message.created_at ? new Date(message.created_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : ""}</small>
                {message.edited_at && !isDeleted && <small className="message-edited-label">Edited</small>}
                {mine && <span className={`message-receipt ${message.read_at ? "seen" : message.delivered_at ? "delivered" : "sent"}`} aria-label={message.read_at ? "Seen" : message.delivered_at ? "Delivered" : "Sent"} title={message.read_at ? "Seen" : message.delivered_at ? "Delivered" : "Sent"}>
                  <svg viewBox="0 0 22 14" aria-hidden="true">
                    <path d="m1.5 7.5 4 4 8-8" />
                    {message.delivered_at && <path d="m7.5 7.5 4 4 8-8" />}
                  </svg>
                  <span>{message.read_at ? "Seen" : message.delivered_at ? "Delivered" : "Sent"}</span>
                </span>}
              </footer>
            </article>
            {!mine && !isDeleted && <ReportContentButton target={{ messageId: Number(message.id) }} label="Report" compact hideTrigger openRequest={reportOpenRequest?.messageId === messageId ? reportOpenRequest.token : 0} />}
            {!mine && replyButton}
            </div>
            {!isDeleted && <div className={`chat-message-extras ${mine ? "mine" : ""}`}>
              {groupedReactions.length > 0 && <div className="message-reaction-list">{groupedReactions.map(reaction => <button type="button" key={reaction.emoji} className={reaction.mine ? "mine-reacted" : ""} onClick={() => void toggleReaction(messageId, reaction.emoji)} aria-label={`${reaction.emoji}, ${reaction.count} reactions`}>{reaction.emoji}<span>{reaction.count}</span></button>)}</div>}
              {editingMessageId !== messageId && <div className="chat-message-actions"><div className="message-action-buttons"><button type="button" className="message-action-button" aria-label="React to message" onClick={event => { const bounds = threadRef.current?.getBoundingClientRect(); const trigger = event.currentTarget.getBoundingClientRect(); setReactionPickerOpensUp(Boolean(bounds && bounds.bottom - trigger.bottom < 75 && trigger.top - bounds.top > bounds.bottom - trigger.bottom)); setDeleteConfirmId(null); setReactionPickerFor(value => value === messageId ? null : messageId); }}>☺<span>+</span></button></div>{reactionPickerFor === messageId && <div className={`message-reaction-picker ${reactionPickerOpensUp ? "opens-up" : ""}`} role="group" aria-label="Choose a reaction">{reactionChoices.map(emoji => <button type="button" key={emoji} aria-label={`React ${emoji}`} onClick={() => void toggleReaction(messageId, emoji)}>{emoji}</button>)}</div>}{deleteConfirmId === messageId && <div className="message-delete-confirm"><span>Delete this message for both people?</span><button type="button" onClick={() => void deleteMessage(message)}>Delete</button><button type="button" onClick={() => setDeleteConfirmId(null)}>Cancel</button></div>}</div>}
            </div>}
          </div>;
        })}
        {!list.length && <div className="chat-empty"><span>♫</span><p>Start with the idea that brought you together.</p></div>}
        {list.length > 0 && searchQuery && !visibleMessages.length && <div className="chat-empty"><span>⌕</span><p>No messages match “{searchQuery}”.</p></div>}
      </section>
      <form className="chat-composer" onSubmit={event => { event.preventDefault(); void send(); }}>
        <label className="form-field"><span>Talking about</span>
          <select value={work} onChange={event => setWork(event.target.value)}>
            {works.map(item => <option key={item.post_id} value={item.post_id}>{label(item.post_id)}</option>)}
          </select>
        </label>
        {replyTo && <div className="replying-to"><span><b>Replying to {replyTo.sender === me ? "your message" : peer}</b><small>{messageSummary(replyTo)}</small></span><button type="button" aria-label="Cancel reply" onClick={() => setReplyTo(null)}>×</button></div>}
        {pendingFile && <div className="pending-media-preview"><div className="pending-preview-content">
          {pendingType.startsWith("image/") && pendingPreviewUrl ? <img src={pendingPreviewUrl} alt={`Preview of ${pendingFile.name}`} />
            : pendingType.startsWith("video/") && pendingPreviewUrl ? <video src={pendingPreviewUrl} controls muted playsInline />
            : pendingType.startsWith("audio/") && pendingPreviewUrl ? <AudioPlayer src={pendingPreviewUrl} title={pendingFile.name} compact durationHint={pendingAudioDuration} waveformData={pendingWaveform} />
            : <span className="pending-document-icon" aria-hidden="true">▤</span>}
          <span className="pending-preview-meta"><b>{pendingFile.name}</b><small>{pendingFile.type || "File"} · {Math.max(1, Math.round(pendingFile.size / 1024))} KB</small></span>
          <button type="button" onClick={() => { setPendingFile(null); setPendingAudioDuration(0); setPendingWaveform(null); }} aria-label="Remove attachment">×</button>
        </div><small className="pending-preview-caption">Preview before sending</small></div>}
        {recording ? <div className="recording-row"><span className="recording-dot" /><b>Recording voice message</b><time>{formatTime(recordingSeconds)}</time><button type="button" className="quiet-action" onClick={() => finishVoiceRecording(true)}>Cancel</button><button type="button" className="primary-action" onClick={() => finishVoiceRecording(false)}>Stop & preview</button></div> : <div className="chat-send-row">
          <div className="attach-wrap">
            <button type="button" className="attach-button" aria-label="Attach a photo, video, or document" aria-expanded={attachmentsOpen} onClick={() => setAttachmentsOpen(value => !value)}>＋</button>
            {attachmentsOpen && <div className="attachment-menu"><button type="button" onClick={() => photoInputRef.current?.click()}>▧ Photos & videos</button><button type="button" onClick={() => documentInputRef.current?.click()}>▤ Documents</button></div>}
            <input ref={photoInputRef} className="visually-hidden-file" type="file" accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm,video/quicktime" onChange={event => chooseFile(event.target.files?.[0])} />
            <input ref={documentInputRef} className="visually-hidden-file" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.rtf,.csv,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain,text/csv,application/rtf" onChange={event => chooseFile(event.target.files?.[0])} />
          </div>
          <input ref={composerRef} maxLength={1000} placeholder="Write a message…" value={text} onChange={event => setText(event.target.value)} />
          {text.trim() || pendingFile ? <button className="primary-action chat-send-button" type="submit" disabled={busy} aria-label="Send message">{busy ? "Sending…" : "Send ↑"}</button> : <button type="button" className="voice-button" aria-label="Record a voice message" onClick={() => void startVoiceRecording()}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M6 11a6 6 0 0 0 12 0M12 17v4m-4 0h8" /></svg></button>}
        </div>}
        <p role="alert" className="page-message">{msg}</p>
      </form>
      </>}
      {contextMenu && contextMessage && createPortal(
        <div className="message-context-layer" onMouseDown={() => setContextMenu(null)} onContextMenu={event => { event.preventDefault(); setContextMenu(null); }}>
          <div className="message-context-menu" role="menu" aria-label="Message actions" style={{ left: contextMenu.x, top: contextMenu.y }} onMouseDown={event => event.stopPropagation()} onContextMenu={event => event.preventDefault()}>
            <div className="message-context-reactions" role="group" aria-label="React to message">
              {reactionChoices.map(emoji => <button type="button" key={emoji} aria-label={`React ${emoji}`} title={`React ${emoji}`} onClick={() => { void toggleReaction(contextMenu.messageId, emoji); setContextMenu(null); }}>{emoji}</button>)}
            </div>
            <div className="message-context-divider" />
            {contextMessageCanEdit && <button type="button" role="menuitem" onClick={() => { setEditDraft(contextMessage.body ?? ""); setEditingMessageId(contextMenu.messageId); setReactionPickerFor(null); setContextMenu(null); }}>Edit message</button>}
            {contextMessageIsMine && <button type="button" role="menuitem" className="danger" onClick={() => { setDeleteConfirmId(contextMenu.messageId); setReactionPickerFor(null); setContextMenu(null); }}>Delete message</button>}
            <button type="button" role="menuitem" onClick={() => void copyMessage(contextMessage)}>Copy message</button>
            {!contextMessageIsMine && <button type="button" role="menuitem" onClick={() => { reportRequestToken.current += 1; setReportOpenRequest({ messageId: contextMenu.messageId, token: reportRequestToken.current }); setContextMenu(null); }}>Report message</button>}
          </div>
        </div>,
        document.body,
      )}
    </main>
  );
}

export default function Page() {
  return <Suspense fallback={<p className="p-6">Loading…</p>}><Chat /></Suspense>;
}
