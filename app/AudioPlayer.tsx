"use client";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

function formatTime(value: number) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

export default function AudioPlayer({ src, title = "Original audio", compact = false, durationHint = 0, waveformData }: { src: string; title?: string; compact?: boolean; durationHint?: number; waveformData?: number[] | null }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(durationHint);
  const [waveform, setWaveform] = useState<number[]>(waveformData ?? []);
  const [failed, setFailed] = useState(false);
  const scrubbing = useRef(false);
  const progress = duration ? Math.min(current / duration, 1) : 0;

  useEffect(() => {
    let active = true;
    let context: AudioContext | null = null;
    setCurrent(0);
    setDuration(durationHint);
    setWaveform(waveformData ?? []);
    if (waveformData?.length) return () => { active = false; };
    setWaveform([]);
    void fetch(src)
      .then(response => {
        if (!response.ok) throw new Error("Audio unavailable");
        return response.arrayBuffer();
      })
      .then(buffer => {
        if (!active) return null;
        context = new AudioContext();
        return context.decodeAudioData(buffer);
      })
      .then(decoded => {
        if (!active || !decoded) return;
        if (!durationHint && Number.isFinite(decoded.duration) && decoded.duration > 0) setDuration(decoded.duration);

        const count = 56;
        const channels = Array.from({ length: decoded.numberOfChannels }, (_, channel) => decoded.getChannelData(channel));
        const rmsValues = Array.from({ length: count }, (_, index) => {
          const from = Math.floor(index * decoded.length / count);
          const to = Math.max(from + 1, Math.floor((index + 1) * decoded.length / count));
          const stride = Math.max(1, Math.floor((to - from) / 256));
          let energy = 0;
          let samples = 0;
          for (let frame = from; frame < Math.min(to, decoded.length); frame += stride) {
            for (const channel of channels) {
              energy += channel[frame] * channel[frame];
              samples += 1;
            }
          }
          return Math.sqrt(energy / Math.max(1, samples));
        });
        const peak = Math.max(...rmsValues, 0.0001);
        setWaveform(rmsValues.map(rms => Math.max(2, Math.round(2 + Math.pow(rms / peak, 0.72) * 16))));
      })
      .catch(() => { if (active) setWaveform([]); })
      .finally(() => { void context?.close(); });
    return () => { active = false; };
  }, [src, durationHint, waveformData]);

  async function togglePlayback() {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      try {
        await audio.play();
        setFailed(false);
      } catch {
        setFailed(true);
      }
    } else {
      audio.pause();
    }
  }

  function seek(value: number) {
    const next = Math.max(0, Math.min(value, duration || 0));
    setCurrent(next);
    if (audioRef.current) audioRef.current.currentTime = next;
  }

  function seekAt(clientX: number, target: HTMLDivElement) {
    if (!duration) return;
    const bounds = target.getBoundingClientRect();
    if (!bounds.width) return;
    seek(((clientX - bounds.left) / bounds.width) * duration);
  }

  function readDuration(audio: HTMLAudioElement) {
    const mediaDuration = Number.isFinite(audio.duration) ? audio.duration : 0;
    const seekableDuration = audio.seekable.length ? audio.seekable.end(audio.seekable.length - 1) : 0;
    return mediaDuration || seekableDuration || durationHint;
  }

  function handleWaveKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!duration) return;
    const step = Math.max(1, duration * 0.02);
    if (event.key === "ArrowRight" || event.key === "ArrowUp") { event.preventDefault(); seek(current + step); }
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") { event.preventDefault(); seek(current - step); }
    else if (event.key === "Home") { event.preventDefault(); seek(0); }
    else if (event.key === "End") { event.preventDefault(); seek(duration); }
  }

  return (
    <div className={`audio-player ${compact ? "compact" : ""} ${playing ? "is-playing" : ""}`}>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={event => setDuration(readDuration(event.currentTarget))}
        onDurationChange={event => setDuration(readDuration(event.currentTarget))}
        onTimeUpdate={event => setCurrent(event.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setCurrent(0); }}
        onError={() => setFailed(true)}
      />
      <button className="audio-play-button" type="button" aria-label={playing ? "Pause audio" : "Play audio"} onClick={togglePlayback}>
        {playing ? <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 4.5v11m7-11v11" /></svg> : <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m7 4.8 8 5.2-8 5.2z" /></svg>}
      </button>
      <div className="audio-player-content">
        <div className="audio-player-meta"><span className="audio-player-title">{title}</span><span className="audio-time">{formatTime(current)} <i>/</i> {formatTime(duration)}</span></div>
        <div
          className="audio-wave"
          role="slider"
          aria-label="Seek through audio"
          aria-valuemin={0}
          aria-valuemax={duration}
          aria-valuenow={Math.round(current)}
          aria-valuetext={`${formatTime(current)} of ${formatTime(duration)}`}
          tabIndex={duration ? 0 : -1}
          onPointerDown={event => { if (!duration) return; scrubbing.current = true; event.currentTarget.setPointerCapture(event.pointerId); seekAt(event.clientX, event.currentTarget); }}
          onPointerMove={event => { if (scrubbing.current) seekAt(event.clientX, event.currentTarget); }}
          onPointerUp={event => { scrubbing.current = false; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
          onPointerCancel={() => { scrubbing.current = false; }}
          onClick={event => seekAt(event.clientX, event.currentTarget)}
          onKeyDown={handleWaveKeyDown}
        >
          {waveform.map((height, index) => <span key={index} className={index / waveform.length <= progress ? "heard" : ""} style={{ height }} />)}
        </div>
        {failed && <span className="audio-error" role="status">Audio couldn’t be loaded.</span>}
      </div>
    </div>
  );
}
