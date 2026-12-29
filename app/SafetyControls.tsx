"use client";

import { type FormEvent, type MouseEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "../lib/supabase";

type ReportTarget = { postId?: number; messageId?: number; profileUserId?: string };

const reasons = [
  ["spam", "Spam or scam"],
  ["harassment", "Harassment or bullying"],
  ["hate", "Hate or threats"],
  ["sexual_content", "Sexual content"],
  ["copyright", "Copyright concern"],
  ["other", "Something else"],
] as const;

export function ReportContentButton({ target, label = "Report", compact = false, openRequest = 0, hideTrigger = false }: { target: ReportTarget; label?: string; compact?: boolean; openRequest?: number; hideTrigger?: boolean }) {
  const [open, setOpen] = useState(false);
  const [panelPosition, setPanelPosition] = useState({ left: 8, top: 8 });
  const [reason, setReason] = useState<(typeof reasons)[number][0]>("spam");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const controlRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openRequest) return;
    const trigger = controlRef.current?.getBoundingClientRect();
    if (trigger) positionPanel(trigger);
    setOpen(true);
    setMessage("");
  }, [openRequest]);

  function positionPanel(trigger: DOMRect) {
    const width = Math.min(290, window.innerWidth - 16);
    const height = Math.min(270, window.innerHeight - 16);
    const left = Math.max(8, Math.min(trigger.left, window.innerWidth - width - 8));
    const below = window.innerHeight - trigger.bottom;
    const top = below < height + 12 && trigger.top > height + 12
      ? trigger.top - height - 8
      : Math.max(8, Math.min(trigger.bottom + 8, window.innerHeight - height - 8));
    setPanelPosition({ left, top });
  }

  function toggleReport(event: MouseEvent<HTMLButtonElement>) {
    if (!open) {
      positionPanel(event.currentTarget.getBoundingClientRect());
    }
    setOpen(value => !value);
    setMessage("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const { error } = await supabase.rpc("submit_content_report", {
      p_post_id: target.postId ?? null,
      p_message_id: target.messageId ?? null,
      p_profile_user_id: target.profileUserId ?? null,
      p_reason: reason,
      p_details: details.trim(),
    });
    setBusy(false);
    if (error) setMessage(error.message);
    else {
      setMessage("Report submitted. Thanks for looking out for the studio.");
      setDetails("");
      setOpen(false);
    }
  }

  return (
    <div ref={controlRef} className={`report-control ${compact ? "is-compact" : ""}`}>
      {!hideTrigger && <button type="button" className="safety-text-button" onClick={toggleReport} aria-expanded={open}>{label}</button>}
      {open && createPortal(<form className="report-panel report-panel-floating" style={{ left: panelPosition.left, top: panelPosition.top }} onSubmit={submit}>
        <b>Report this {target.messageId ? "message" : target.postId ? "post" : "profile"}</b>
        <label><span>Reason</span><select value={reason} onChange={event => setReason(event.target.value as typeof reason)}>{reasons.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
        <label><span>Details (optional)</span><textarea maxLength={1000} rows={3} value={details} onChange={event => setDetails(event.target.value)} placeholder="Add context for the review team" /></label>
        <div className="report-actions"><button className="primary-action" type="submit" disabled={busy}>{busy ? "Sending…" : "Submit report"}</button><button className="quiet-action" type="button" onClick={() => setOpen(false)}>Cancel</button></div>
      </form>, document.body)}
      {message && <small className="safety-feedback" role="status">{message}</small>}
    </div>
  );
}

export default function SafetyControls({ userId, peerId, peerName, showMute = false, onBlockedChange, postId }: {
  postId?: number;
  userId: string;
  peerId: string;
  peerName: string;
  showMute?: boolean;
  onBlockedChange?: (blocked: boolean) => void;
}) {
  const [blocked, setBlocked] = useState(false);
  const [muted, setMuted] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const blockedChangeRef = useRef(onBlockedChange);
  blockedChangeRef.current = onBlockedChange;

  useEffect(() => {
    let active = true;
    if (!userId || !peerId || userId === peerId) return;
    Promise.all([
      supabase.from("user_blocks").select("blocked_id").eq("blocker_id", userId).eq("blocked_id", peerId).maybeSingle(),
      showMute ? supabase.from("conversation_mutes").select("peer_id").eq("user_id", userId).eq("peer_id", peerId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    ]).then(([blockResult, muteResult]) => {
      if (!active) return;
      const isBlocked = Boolean(blockResult.data);
      setBlocked(isBlocked);
      setMuted(Boolean(muteResult.data));
      if (isBlocked) blockedChangeRef.current?.(true);
      if (blockResult.error || muteResult.error) setMessage((blockResult.error ?? muteResult.error)?.message ?? "Couldn’t load safety settings.");
    });
    return () => { active = false; };
  }, [userId, peerId, showMute]);

  async function toggleMute() {
    setBusy(true);
    setMessage("");
    const result = muted
      ? await supabase.from("conversation_mutes").delete().eq("user_id", userId).eq("peer_id", peerId)
      : await supabase.from("conversation_mutes").insert({ user_id: userId, peer_id: peerId });
    setBusy(false);
    if (result.error) setMessage(result.error.message);
    else setMuted(value => !value);
  }

  async function toggleBlock() {
    if (!blocked) {
      setConfirmBlock(true);
      return;
    }
    setBusy(true);
    setMessage("");
    const { error } = await supabase.from("user_blocks").delete().eq("blocker_id", userId).eq("blocked_id", peerId);
    setBusy(false);
    if (error) setMessage(error.message);
    else {
      setBlocked(false);
      setConfirmBlock(false);
      blockedChangeRef.current?.(false);
    }
  }

  async function confirmAndBlock() {
    setBusy(true);
    setMessage("");
    const { error } = await supabase.from("user_blocks").insert({ blocker_id: userId, blocked_id: peerId });
    setBusy(false);
    if (error && error.code !== "23505") setMessage(error.message);
    else {
      setBlocked(true);
      setConfirmBlock(false);
      blockedChangeRef.current?.(true);
    }
  }

  if (!userId || !peerId || userId === peerId) return null;

  return (
    <details className="safety-menu">
      <summary aria-label={`Safety controls for ${peerName}`} title="Safety controls">•••</summary>
      <div className="safety-menu-panel">
        {showMute && <button type="button" disabled={busy} onClick={() => void toggleMute()}>{muted ? "Unmute conversation" : "Mute conversation"}</button>}
        {!confirmBlock ? <button type="button" disabled={busy} onClick={() => void toggleBlock()}>{blocked ? `Unblock ${peerName}` : `Block ${peerName}`}</button> : <div className="block-confirm"><b>Block {peerName}?</b><p>They won’t be able to send messages to you, and this chat will be hidden from your conversations.</p><div><button type="button" disabled={busy} onClick={() => void confirmAndBlock()}>{busy ? "Blocking…" : "Block person"}</button><button type="button" className="quiet-action" onClick={() => setConfirmBlock(false)}>Cancel</button></div></div>}
        {postId && <ReportContentButton target={{ postId }} label="Report post" compact />}
        <ReportContentButton target={{ profileUserId: peerId }} label={`Report ${peerName}`} compact />
        {message && <small className="safety-feedback" role="status">{message}</small>}
      </div>
    </details>
  );
}
