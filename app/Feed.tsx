"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import AudioPlayer from "./AudioPlayer";
import CollaborationRequestButton from "./CollaborationRequestButton";
import SafetyControls from "./SafetyControls";
import { supabase } from "../lib/supabase";

const box = "w-full border rounded p-2";
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const AUDIO_MIMES_BY_EXTENSION: Record<string, string[]> = {
  mp3: ["audio/mpeg"], m4a: ["audio/mp4", "audio/x-m4a"], mp4: ["audio/mp4"],
  wav: ["audio/wav", "audio/x-wav"], ogg: ["audio/ogg"], webm: ["audio/webm"],
  flac: ["audio/flac"], aac: ["audio/aac", "audio/x-aac"],
};

function supportedAudioType(file: File) {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const allowedMimes = AUDIO_MIMES_BY_EXTENSION[extension];
  if (!allowedMimes) return null;
  if (file.type && file.type !== "application/octet-stream" && !allowedMimes.includes(file.type.toLowerCase())) return null;
  return file.type && allowedMimes.includes(file.type.toLowerCase()) ? file.type.toLowerCase() : allowedMimes[0];
}

type AudioTeaserRange = { start: number; end: number; duration: number };

function AudioTeaserSelector({ file, onRangeChange }: { file: File; onRangeChange: (range: AudioTeaserRange | null) => void }) {
  const [url, setUrl] = useState("");
  const [duration, setDuration] = useState(0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [playhead, setPlayhead] = useState(0);
  const [waveform, setWaveform] = useState<number[]>([]);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ mode: "start" | "end" | "range"; x: number; start: number; end: number } | null>(null);
  const rangeChangeRef = useRef(onRangeChange);
  rangeChangeRef.current = onRangeChange;

  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    let cancelled = false;
    setUrl(objectUrl);
    setDuration(0);
    setStart(0);
    setEnd(0);
    setWaveform([]);
    setPlaying(false);
    rangeChangeRef.current(null);
    const context = new AudioContext();
    void file.arrayBuffer().then(buffer => context.decodeAudioData(buffer)).then(decoded => {
      if (cancelled) return;
      const total = decoded.duration;
      const channel = decoded.getChannelData(0);
      const count = 84;
      const bars = Array.from({ length: count }, (_, index) => {
        const from = Math.floor(index * channel.length / count);
        const to = Math.max(from + 1, Math.floor((index + 1) * channel.length / count));
        let energy = 0;
        for (let sample = from; sample < Math.min(to, channel.length); sample += 1) energy += channel[sample] * channel[sample];
        const rms = Math.sqrt(energy / Math.max(1, Math.min(to, channel.length) - from));
        return Math.max(12, Math.min(96, Math.round(12 + rms * 168)));
      });
      setDuration(total);
      setStart(0);
      setEnd(Math.min(total, 20));
      setWaveform(bars);
    }).catch(() => {
      if (cancelled) return;
      setDuration(0);
    }).finally(() => { void context.close(); });
    return () => { cancelled = true; URL.revokeObjectURL(objectUrl); };
  }, [file]);

  useEffect(() => {
    if (duration > 0 && end > start && end - start <= 20) rangeChangeRef.current({ start, end, duration });
  }, [duration, start, end]);

  function updateRange(mode: "start" | "end" | "range", delta: number, originStart = start, originEnd = end) {
    if (mode === "start") {
      const nextStart = Math.max(Math.max(0, originEnd - 20), Math.min(originEnd - 1, originStart + delta));
      setStart(Math.round(nextStart * 10) / 10);
    } else if (mode === "end") {
      const nextEnd = Math.min(Math.min(duration, originStart + 20), Math.max(originStart + 1, originEnd + delta));
      setEnd(Math.round(nextEnd * 10) / 10);
    } else {
      const length = originEnd - originStart;
      const nextStart = Math.max(0, Math.min(duration - length, originStart + delta));
      setStart(Math.round(nextStart * 10) / 10);
      setEnd(Math.round((nextStart + length) * 10) / 10);
    }
  }

  useEffect(() => {
    function move(event: PointerEvent) {
      const drag = dragRef.current;
      const width = stageRef.current?.getBoundingClientRect().width ?? 0;
      if (!drag || !width || !duration) return;
      updateRange(drag.mode, (event.clientX - drag.x) / width * duration, drag.start, drag.end);
    }
    function finish() { dragRef.current = null; }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
  }, [duration]);

  function beginDrag(event: ReactPointerEvent, mode: "start" | "end" | "range") {
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = { mode, x: event.clientX, start, end };
  }

  function nudge(mode: "start" | "end", amount: number) {
    updateRange(mode, amount);
  }

  async function audition() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) { audio.pause(); setPlaying(false); return; }
    audio.currentTime = start;
    setPlayhead(start);
    try { await audio.play(); setPlaying(true); } catch { setPlaying(false); }
  }

  const fmt = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const rest = (seconds - mins * 60).toFixed(1).padStart(4, "0");
    return `${String(mins).padStart(2, "0")}:${rest}`;
  };
  const startPct = duration ? start / duration * 100 : 0;
  const endPct = duration ? end / duration * 100 : 0;
  const clipLength = Math.max(0, end - start);

  return <section className="audio-teaser-editor" aria-label="Select an audio teaser">
    <div className="audio-teaser-head"><div><b>Choose your audio excerpt</b><small>{file.name} · {duration ? `${fmt(duration)} total` : "Reading audio…"}</small></div>
      <button type="button" className="audio-teaser-audition" onClick={audition} disabled={!duration} aria-label={playing ? "Pause excerpt" : "Audition selected excerpt"}><span aria-hidden="true">{playing ? "Ⅱ" : "▶"}</span>{playing ? "Pause" : "Audition"}</button>
    </div>
    <audio ref={audioRef} src={url || undefined} preload="metadata" className="audio-teaser-source" onLoadedMetadata={event => {
      if (!duration && Number.isFinite(event.currentTarget.duration)) {
        setDuration(event.currentTarget.duration);
        setEnd(Math.min(event.currentTarget.duration, 20));
      }
    }} onTimeUpdate={event => {
      setPlayhead(event.currentTarget.currentTime);
      if (event.currentTarget.currentTime >= end && playing) { event.currentTarget.pause(); setPlaying(false); }
    }} onEnded={() => setPlaying(false)} />
    {duration > 0 ? <>
      <div className="audio-teaser-ruler" aria-hidden="true"><span>00:00</span><span>{fmt(duration / 4)}</span><span>{fmt(duration / 2)}</span><span>{fmt(duration * .75)}</span><span>{fmt(duration)}</span></div>
      <div className="audio-teaser-stage" ref={stageRef} role="group" aria-label="Audio waveform and selected excerpt">
        <div className="audio-teaser-bars" aria-hidden="true">{waveform.map((height, index) => <span key={index} style={{ height: `${height}%` }} className={index / waveform.length >= startPct / 100 && index / waveform.length <= endPct / 100 ? "is-selected" : ""} />)}</div>
        <div className="audio-teaser-window" style={{ left: `${startPct}%`, width: `${Math.max(0, endPct - startPct)}%` }} onPointerDown={event => beginDrag(event, "range")} aria-label="Drag to move selected excerpt">
          <span className="audio-teaser-playhead" style={{ left: `${Math.max(0, Math.min(100, (playhead - start) / Math.max(.01, clipLength) * 100))}%` }} />
          <button type="button" className="audio-teaser-handle is-start" role="slider" aria-label="Excerpt start" aria-valuemin={0} aria-valuemax={Math.max(0, end - 1)} aria-valuenow={Number(start.toFixed(1))} onPointerDown={event => beginDrag(event, "start")} onKeyDown={event => { if (event.key === "ArrowLeft") nudge("start", -.1); if (event.key === "ArrowRight") nudge("start", .1); }} />
          <button type="button" className="audio-teaser-handle is-end" role="slider" aria-label="Excerpt end" aria-valuemin={Math.min(duration, start + 1)} aria-valuemax={duration} aria-valuenow={Number(end.toFixed(1))} onPointerDown={event => beginDrag(event, "end")} onKeyDown={event => { if (event.key === "ArrowLeft") nudge("end", -.1); if (event.key === "ArrowRight") nudge("end", .1); }} />
        </div>
      </div>
      <div className="audio-teaser-readouts"><div><small>Starts at</small><b>{fmt(start)}</b><span>{start.toFixed(1)}s</span></div><div className="clip-length"><small>Clip length</small><b>{clipLength.toFixed(1)}s</b></div><div><small>Ends at</small><b>{fmt(end)}</b><span>{end.toFixed(1)}s</span></div></div>
      <p className="audio-teaser-hint">Drag the cyan or pink handle to trim, or drag the highlighted section to move it. Listeners get only this excerpt (up to 20 seconds).</p>
    </> : <small className="audio-teaser-hint">Loading waveform…</small>}
  </section>;
}

async function encodeAudioTeaser(file: File, start: number, end: number) {
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await file.arrayBuffer());
    const outputSampleRate = Math.min(decoded.sampleRate, 44100);
    const frameCount = Math.floor((end - start) * outputSampleRate);
    if (frameCount < outputSampleRate) throw new Error("Choose at least one second for the audio excerpt.");
    if (end - start > 20) throw new Error("Audio excerpts can be up to 20 seconds long.");
    const channels = Math.min(decoded.numberOfChannels, 2);
    const bytesPerSample = 2;
    const dataSize = frameCount * channels * bytesPerSample;
    const wav = new ArrayBuffer(44 + dataSize);
    const view = new DataView(wav);
    const writeText = (offset: number, value: string) => { for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i)); };
    writeText(0, "RIFF"); view.setUint32(4, 36 + dataSize, true); writeText(8, "WAVE");
    writeText(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
    view.setUint16(22, channels, true); view.setUint32(24, outputSampleRate, true);
    view.setUint32(28, outputSampleRate * channels * bytesPerSample, true);
    view.setUint16(32, channels * bytesPerSample, true); view.setUint16(34, 16, true);
    writeText(36, "data"); view.setUint32(40, dataSize, true);
    let offset = 44;
    for (let frame = 0; frame < frameCount; frame += 1) {
      const sourcePosition = start * decoded.sampleRate + frame * decoded.sampleRate / outputSampleRate;
      const sourceFrame = Math.min(decoded.length - 1, Math.floor(sourcePosition));
      const nextFrame = Math.min(decoded.length - 1, sourceFrame + 1);
      const fraction = sourcePosition - sourceFrame;
      for (let channel = 0; channel < channels; channel += 1) {
        const samples = decoded.getChannelData(channel);
        const sample = Math.max(-1, Math.min(1, samples[sourceFrame] * (1 - fraction) + samples[nextFrame] * fraction));
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        offset += bytesPerSample;
      }
    }
    return new File([wav], `audio-teaser-${crypto.randomUUID()}.wav`, { type: "audio/wav" });
  } finally {
    await context.close();
  }
}

export default function Feed({ userId, view, role }: { userId: string; view: string; role: string }) {
  const [feedTab, setFeedTab] = useState<"you" | "all">("you");
  const [lookingFor, setLookingFor] = useState("");
  const [requested, setRequested] = useState<Set<number>>(new Set());
  const [loaded, setLoaded] = useState(false);
  const [posts, setPosts] = useState<any[]>([]);
  const [type, setType] = useState("Lyrics");
  const [lang, setLang] = useState("Hindi");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [teaser, setTeaser] = useState(false);
  const [teaserLineStart, setTeaserLineStart] = useState(0);
  const [teaserLineEnd, setTeaserLineEnd] = useState(1);
  const [audioTeaserRange, setAudioTeaserRange] = useState<AudioTeaserRange | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const draftLines = text.split(/\r?\n/);
  const safeLineStart = Math.min(teaserLineStart, Math.max(0, draftLines.length - 1));
  const safeLineEnd = Math.max(safeLineStart, Math.min(teaserLineEnd, Math.max(0, draftLines.length - 1)));
  const teaserText = draftLines.slice(safeLineStart, safeLineEnd + 1).join("\n").trim();

  function changePostType(nextType: string) {
    setType(nextType);
    if (nextType === "Poem" || nextType === "Shayari") {
      setFile(null);
      setFileKey(key => key + 1);
      setAudioTeaserRange(null);
    }
    setMsg("");
  }

  async function load() {
    const [postsResult, blocksResult, acceptedResult] = await Promise.all([
      supabase.from("posts")
        .select("*, profiles!posts_author_fkey(name, avatar_path, is_open_to_collaborate), post_bodies(body)")
        .order("created_at", { ascending: false }),
      supabase.from("user_blocks").select("blocked_id").eq("blocker_id", userId),
      supabase.from("requests").select("post_id, status").eq("from_user", userId),
    ]);
    const { data, error } = postsResult;
    if (error) return setMsg(error.code === "PGRST204" && error.message.includes("is_open_to_collaborate")
      ? "Profile setup is incomplete. Apply Supabase migration 202612280009_collaboration_availability.sql, then refresh the feed. If it is already applied, reload the Supabase API schema."
      : error.message);
    if (blocksResult.error) return setMsg(blocksResult.error.message);
    if (acceptedResult.error) return setMsg(acceptedResult.error.message);
    const acceptedPostIds = new Set((acceptedResult.data ?? []).filter(row => row.status === "accepted").map(row => Number(row.post_id)));
    setRequested(new Set((acceptedResult.data ?? []).map(row => Number(row.post_id))));
    const blockedIds = new Set((blocksResult.data ?? []).map(row => row.blocked_id));
    const visiblePosts = data.filter(post => !blockedIds.has(post.author)).map(post => ({
      ...post,
      _hasFullAccess: !post.is_teaser || post.author === userId || acceptedPostIds.has(Number(post.id)),
    }));
    setPosts(visiblePosts);
    setLoaded(true);
    const paths = visiblePosts.map(p => p.is_teaser && !acceptedPostIds.has(Number(p.id)) ? p.audio_teaser_path : p.audio_path).filter(Boolean);
    if (paths.length) {
      const res = await supabase.storage.from("audio").createSignedUrls(paths, 3600);
      setUrls(Object.fromEntries((res.data ?? []).map(u => [u.path, u.signedUrl])));
    }
  }

  useEffect(() => { load(); }, []);

  async function publish() {
    const body = type === "Beat" ? "" : text.trim();
    if (!title.trim()) return setMsg("Add a title first.");
    if (type === "Beat" && !file) return setMsg("Choose an audio file for your beat.");
    if ((type === "Poem" || type === "Shayari") && !body) return setMsg(`Write your ${type.toLowerCase()} before publishing.`);
    if (type !== "Beat" && !body && !file) return setMsg("Add some writing or choose an audio file before publishing.");
    if (teaser && body && !teaserText) return setMsg("Choose at least one written line for the public teaser.");
    const audioType = file ? supportedAudioType(file) : null;
    if (file && file.size > MAX_AUDIO_BYTES) return setMsg("Choose audio smaller than 10 MB.");
    if (file && !audioType) return setMsg("Choose an MP3, M4A, WAV, OGG, WebM, FLAC, or AAC audio file.");
    setBusy(true);
    setMsg("");
    const preview = title.trim();
    let audio_path: string | null = null;
    let audio_teaser_path: string | null = null;
    let audioTeaserFile: File | null = null;
    if (teaser && file) {
      if (!audioTeaserRange) { setBusy(false); return setMsg("Wait for the audio preview to load and choose the teaser section."); }
      try {
        audioTeaserFile = await encodeAudioTeaser(file, audioTeaserRange.start, audioTeaserRange.end);
      } catch (error) {
        setBusy(false);
        return setMsg(error instanceof Error ? `Couldn’t prepare the audio teaser. ${error.message}` : "Couldn’t prepare the audio teaser in this browser.");
      }
    }
    if (file) {
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "audio";
      audio_path = `${userId}/${crypto.randomUUID()}.${extension}`;
      const up = await supabase.storage.from("audio").upload(audio_path, file, { contentType: audioType!, upsert: false });
      if (up.error) { setBusy(false); return setMsg(up.error.message); }
      if (audioTeaserFile) {
        audio_teaser_path = `${userId}/${crypto.randomUUID()}-teaser.wav`;
        const teaserUpload = await supabase.storage.from("audio").upload(audio_teaser_path, audioTeaserFile, { contentType: "audio/wav", upsert: false });
        if (teaserUpload.error) {
          const cleanup = await supabase.storage.from("audio").remove([audio_path]);
          setBusy(false);
          return setMsg(cleanup.error ? `${teaserUpload.error.message} Original audio cleanup failed: ${cleanup.error.message}` : teaserUpload.error.message);
        }
      }
    }
    const { data, error } = await supabase
      .from("posts")
      .insert({ type, lang: lang.trim() || "Any", preview, is_teaser: teaser, audio_path, audio_teaser_path, teaser_text: teaser && body ? teaserText : "", ...(lookingFor.trim() ? { looking_for: lookingFor.trim() } : {}) })
      .select("id")
      .single();
    if (error) {
      const cleanupPaths = [audio_path, audio_teaser_path].filter((path): path is string => Boolean(path));
      const cleanup = cleanupPaths.length ? await supabase.storage.from("audio").remove(cleanupPaths) : null;
      const detail = error.code === "PGRST204" && error.message.includes("looking_for")
        ? "Apply Supabase migration 202612290013_feed_and_audio_fix.sql, then reload the page."
        : error.code === "PGRST204" && (error.message.includes("audio_teaser_path") || error.message.includes("teaser_text"))
        ? "Apply Supabase migration 202612280011_protected_teasers.sql, then reload the page."
        : error.message;
      setMsg(cleanup?.error ? `${detail} Audio cleanup failed: ${cleanup.error.message}` : detail);
    }
    else {
      const res = body ? await supabase.from("post_bodies").insert({ post_id: data.id, body }) : null;
      if (res?.error) {
        const removal = await supabase.from("posts").delete().eq("id", data.id);
        const cleanupPaths = [audio_path, audio_teaser_path].filter((path): path is string => Boolean(path));
        const cleanup = !removal.error && cleanupPaths.length ? await supabase.storage.from("audio").remove(cleanupPaths) : null;
        const cleanupError = removal.error?.message ?? cleanup?.error?.message;
        setMsg(cleanupError ? `${res.error.message} Cleanup failed: ${cleanupError}` : res.error.message);
      } else {
        setText("");
        setTitle("");
        setLookingFor("");
        setFile(null);
        setFileKey(k => k + 1);
        setTeaser(false);
        setAudioTeaserRange(null);
        setTeaserLineStart(0);
        setTeaserLineEnd(1);
        setMsg("Posted. Others can find it in the feed, and it’s on your profile.");
        await load();
      }
    }
    setBusy(false);
  }

  // Beat needs words; every written post needs a tune.
  const needsOf = (post: any) => post.type === "Beat" ? "words" : "tune";
  const forYou = posts.filter(post => post.author !== userId
    && post.profiles?.is_open_to_collaborate !== false
    && !requested.has(Number(post.id))
    && (role === "Both" || needsOf(post) === (role === "I make music" ? "tune" : "words")));
  const shown = feedTab === "you" ? forYou : posts;

  return (
    <div className={`studio-page ${view === "new" ? "post-editor-page" : "feed-page"}`}>
      {view === "feed" && <header className="feed-hero">
        <h1>Which half-song can you complete today?</h1>
      </header>}
      {view === "new" && <header className="page-heading"><p className="eyebrow">01 / Share a draft</p><h1>New post</h1><p>A few lines or a loop is enough to get started.</p></header>}
      <p role="alert" className="page-message">{msg}</p>

      {view === "new" && (
        <article className="post-editor-card">
          <label className="form-field"><span>Post type</span>
            <select className={box} value={type} onChange={e => changePostType(e.target.value)}>
              <option>Lyrics</option><option>Beat</option><option>Shayari</option><option>Poem</option>
            </select>
          </label>
          <div className="post-type-chips" aria-label="Choose post type">
            {["Lyrics", "Beat", "Shayari", "Poem"].map(option => <button key={option} type="button" className={type === option ? "selected" : ""} onClick={() => changePostType(option)}>{option}</button>)}
          </div>
          <label className="form-field"><span>Language</span>
            <select className={box} value={lang} onChange={e => setLang(e.target.value)}>
              {["Hindi", "English", "Urdu", "Bengali", "Punjabi", "Tamil", "Telugu", "Marathi", "Other"].map(language => <option key={language}>{language}</option>)}
            </select>
          </label>
          <label className="form-field"><span>Title</span>
            <input className={box} placeholder="Give your idea a name" value={title} onChange={e => setTitle(e.target.value)} maxLength={100} />
          </label>
          <label className="form-field"><span>Looking for <small>(optional)</small></span>
            <input className={box} placeholder="e.g. a soft acoustic tune" value={lookingFor} onChange={e => setLookingFor(e.target.value)} maxLength={140} />
          </label>
          {type !== "Beat" && <label className="form-field"><span>Your idea <small>(optional with audio)</small></span>
            <textarea className={box} rows={4} maxLength={10000} placeholder="Write a few lines…" value={text} onChange={e => setText(e.target.value)} />
          </label>}
          {type !== "Poem" && type !== "Shayari" && <label className="form-field audio-upload-field"><span>Audio {type === "Beat" ? "(required)" : "(optional)"}</span>
            <span className="audio-upload-control"><span>{file?.name ?? "Choose audio · Max 10 MB"}</span><span className="upload-icon" aria-hidden="true">⇧</span></span>
            <input key={fileKey} type="file" accept=".mp3,.m4a,.mp4,.wav,.ogg,.webm,.flac,.aac,audio/mpeg,audio/mp4,audio/wav,audio/ogg,audio/webm,audio/flac,audio/aac" className="visually-hidden-file" onChange={e => {
              const selected = e.target.files?.[0] ?? null;
              if (!selected) return setFile(null);
              if (selected.size > MAX_AUDIO_BYTES) { setFile(null); setFileKey(key => key + 1); setMsg("Choose audio smaller than 10 MB."); return; }
              if (!supportedAudioType(selected)) { setFile(null); setFileKey(key => key + 1); setMsg("Choose an MP3, M4A, WAV, OGG, WebM, FLAC, or AAC audio file."); return; }
              setFile(selected);
              setMsg("");
            }} />
          </label>}
          <label className={`teaser-option ${teaser ? "is-on" : ""}`}><input type="checkbox" checked={teaser} onChange={e => setTeaser(e.target.checked)} /><span className="teaser-lock" aria-hidden="true">♙</span><span><b>Publish as a locked teaser</b><small>Show only a preview until you accept a request.</small></span><span className="teaser-state">{teaser ? "On" : "Off"}</span></label>
          {teaser && <section className="teaser-selection" aria-label="Choose public teaser content">
            <div><b>Choose what people can preview</b><small>Only the selection below is public. Your complete draft stays private until you accept a collaboration request.</small></div>
            {type !== "Beat" && text.trim() && <><div className="teaser-line-range">
              <label className="form-field"><span>First line</span><select value={safeLineStart} onChange={event => {
                const next = Number(event.target.value);
                setTeaserLineStart(next);
                if (next > teaserLineEnd) setTeaserLineEnd(next);
              }}>{draftLines.map((line, index) => <option key={index} value={index}>Line {index + 1}: {(line.trim() || "(blank line)").slice(0, 48)}</option>)}</select></label>
              <label className="form-field"><span>Last line</span><select value={safeLineEnd} onChange={event => setTeaserLineEnd(Number(event.target.value))}>{draftLines.slice(safeLineStart).map((line, offset) => {
                const index = safeLineStart + offset;
                return <option key={index} value={index}>Line {index + 1}: {(line.trim() || "(blank line)").slice(0, 48)}</option>;
              })}</select></label>
            </div>
            <blockquote className="teaser-text-preview">{teaserText}</blockquote></>}
            {file && <AudioTeaserSelector file={file} onRangeChange={setAudioTeaserRange} />}
            {type === "Beat" && !file && <small className="audio-teaser-hint">Choose an audio file to select the public preview section.</small>}
          </section>}
          <button className="primary-action" onClick={publish} disabled={busy}><span aria-hidden="true">→</span>{busy ? "Publishing…" : "Publish post"}</button>
        </article>
      )}

      {view === "feed" && <>
        <div className="post-type-chips" role="group" aria-label="Filter feed">
          {([["you", "For you"], ["all", "All"]] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={feedTab === key} className={feedTab === key ? "selected" : ""} onClick={() => setFeedTab(key)}>{label}</button>)}
        </div>
        <div className="feed-list">{shown.map(p => {
        const full = Array.isArray(p.post_bodies) ? p.post_bodies[0]?.body : p.post_bodies?.body;
        const shownBody = p.is_teaser && !full ? p.teaser_text : full;
        const audioPath = p.is_teaser ? (urls[p.audio_path] ? p.audio_path : p.audio_teaser_path) : p.audio_path;
        const avatar = p.profiles?.avatar_path
          ? supabase.storage.from("avatars").getPublicUrl(p.profiles.avatar_path).data.publicUrl
          : "";
        return (
          <article key={p.id} data-type={p.type} className="post-card">
            <header className="flex items-center gap-3">
              {avatar ? <img src={avatar} alt="" className="avatar" /> : <span className="avatar">{p.profiles?.name?.[0]?.toUpperCase()}</span>}
              <div className="flex-1">
                <Link href={`/profile/${p.author}`} className="font-semibold post-author">{p.profiles?.name}</Link>
                <small className="block opacity-60">{p.lang}, {new Date(p.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</small>
              </div>
              <span className="chip">{p.type}</span>
              <span className="chip">{needsOf(p) === "tune" ? "Needs a tune" : "Needs words"}</span>
            </header>
            <Link href={`/post/${p.id}`} className="post-detail-link"><b className="post-card-title">{p.preview}</b>{shownBody && <p className="whitespace-pre-wrap text-lg my-3">{shownBody}</p>}<small>Open post →</small></Link>
            {p.looking_for && <small className="block opacity-60 mb-2">Looking for: {p.looking_for}</small>}
            {p.is_teaser && !p._hasFullAccess && <small className="block opacity-60 mb-2">Locked teaser · Request to collaborate to unlock the full work.</small>}
            {audioPath && urls[audioPath] && <AudioPlayer src={urls[audioPath]} title={`${p.type}${p.is_teaser && audioPath === p.audio_teaser_path ? " teaser" : ""} from ${p.profiles?.name ?? "the studio"}`} compact />}
            {p.is_teaser && p.audio_path && !p._hasFullAccess && !p.audio_teaser_path && <small className="block opacity-60 mb-2">This older locked post has no audio excerpt yet.</small>}
            {p.author !== userId && <div className="post-safety-row">
              {requested.has(Number(p.id))
                ? <small className="opacity-60">You’ve already sent a request for this.</small>
                : <CollaborationRequestButton postId={p.id} creatorOpen={p.profiles?.is_open_to_collaborate !== false} label={needsOf(p) === "tune" ? "I can compose this" : "I can write for this"} onSent={() => setRequested(current => new Set(current).add(Number(p.id)))} />}
              <SafetyControls userId={userId} postId={p.id} peerId={p.author} peerName={p.profiles?.name ?? "creator"} onBlockedChange={blocked => { if (blocked) setPosts(current => current.filter(item => item.author !== p.author)); else void load(); }} />
            </div>}
          </article>
        );
        })}{loaded && !shown.length && <article className="empty-state"><span className="empty-note">♫</span>{feedTab === "you" && posts.length
          ? <><h3>Nothing matched to you yet</h3><button type="button" className="text-link" onClick={() => setFeedTab("all")}>See all posts →</button></>
          : <><h3>The room is quiet for now</h3><Link href="/?tab=new" className="text-link">Create a post →</Link></>}</article>}</div>
      </>}
    </div>
  );
}
