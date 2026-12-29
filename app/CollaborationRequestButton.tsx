"use client";

import { useState } from "react";
import { supabase } from "../lib/supabase";

const terms = [
  "Both collaborators own an equal share of new work created together.",
  "Both collaborators are credited wherever the collaboration is shared.",
  "Neither collaborator may publish, release, license, or monetize the collaboration without the other collaborator’s written agreement.",
  "Each person keeps ownership of work they created before this collaboration.",
];

export default function CollaborationRequestButton({ postId, creatorOpen = true, label = "Request to collaborate", onSent }: { postId: number; creatorOpen?: boolean; label?: string; onSent?: () => void }) {
  const [open, setOpen] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function sendRequest() {
    if (!accepted) {
      setMessage("Review and accept the terms before sending your request.");
      return;
    }
    setBusy(true);
    setMessage("");
    const { error } = await supabase.rpc("submit_collaboration_request", { p_post_id: postId, p_accept_terms: accepted, p_terms_version: "half-song-v1" });
    setBusy(false);
    if (error) {
      setMessage(error.code === "23505" ? "You already asked to collaborate." : error.message);
      return;
    }
    setMessage("Request sent. Your acceptance is recorded; the collaboration opens when both people accept.");
    setOpen(false);
    onSent?.();
  }

  if (!creatorOpen) return <p className="collaboration-closed-note" role="status">This creator has paused new collaboration requests.</p>;

  return (
    <div className="collaboration-request">
      {!open ? (
        <button className="primary-action" onClick={() => { setMessage(""); setOpen(true); }}>
          {label} <span aria-hidden="true">→</span>
        </button>
      ) : (
        <section className="agreement-review" aria-label="Collaboration terms">
          <div>
            <p className="eyebrow">Before you send</p>
            <h3>Collaboration terms · Version 1</h3>
          </div>
          <ul>{terms.map(term => <li key={term}>{term}</li>)}</ul>
          <label className="agreement-check">
            <input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} />
            <span>I’ve reviewed and accept these terms.</span>
          </label>
          <div className="agreement-actions">
            <button className="primary-action" disabled={busy || !accepted} onClick={sendRequest}>{busy ? "Sending…" : "Accept terms & send request"}</button>
            <button className="quiet-action" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </section>
      )}
      {message && <p role="status" className="page-message">{message}</p>}
    </div>
  );
}
