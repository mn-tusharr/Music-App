"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "../lib/supabase";

export default function Requests({ userId }: { userId: string }) {
  const [list, setList] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [contacts, setContacts] = useState<Record<string, string>>({});
  const [mine, setMine] = useState("");
  const [termsChecked, setTermsChecked] = useState<Record<number, boolean>>({});

  async function load() {
    const [requestsResult, blocksResult] = await Promise.all([
      supabase.from("requests")
        .select("*, profiles!requests_from_user_fkey(name), posts(type, preview, author)")
        .order("created_at", { ascending: false }),
      supabase.from("user_blocks").select("blocked_id").eq("blocker_id", userId),
    ]);
    const { data, error } = requestsResult;
    if (error) setMsg(error.message);
    else if (blocksResult.error) setMsg(blocksResult.error.message);
    else {
      const blocked = new Set((blocksResult.data ?? []).map(row => row.blocked_id));
      setList(data.filter(request => {
        const post = Array.isArray(request.posts) ? request.posts[0] : request.posts;
        const peerId = request.from_user === userId ? post?.author : request.from_user;
        return !blocked.has(peerId);
      }));
    }
    const c = await supabase.from("contacts").select("*");
    if (c.error) return setMsg(c.error.message);
    const map = Object.fromEntries(c.data.map(x => [x.user_id, x.contact]));
    setContacts(map);
    setMine(map[userId] ?? "");
  }
  

  useEffect(() => {
    void load();
    const channel = supabase.channel(`requests-page:${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "requests" }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [userId]);

  async function acceptTerms(id: number) {
    if (!termsChecked[id]) return setMsg("Review and check the agreement before accepting it.");
    setMsg("");
    const request = list.find(item => item.id === id);
    const { error } = await supabase.rpc("accept_collaboration_terms", { p_request_id: id, p_accept_terms: true, p_terms_version: request?.agreement_version ?? "" });
    if (error) setMsg(error.message);
    else {
      setTermsChecked(current => ({ ...current, [id]: false }));
      setMsg("Your acceptance is recorded.");
      await load();
    }
  }

  async function decline(id: number) {
    const { error } = await supabase.rpc("decline_collaboration_request", { p_request_id: id });
    if (error) setMsg(error.message);
    else await load();
  }

  async function saveContact() {
    if (!mine.trim()) return setMsg("Enter a contact first.");
    const { error } = await supabase.from("contacts").upsert({ user_id: userId, contact: mine.trim() });
    setMsg(error ? error.message : "Contact saved.");
  }

  return (
    <section className="studio-page requests-page">
      <header className="page-heading"><p className="eyebrow">Make the next move</p><h1>Requests</h1><p>Meet the people who want to build something with you.</p></header>
      <article className="contact-card"><div><p className="eyebrow">Keep creating together</p><h2>Your contact</h2><p>Only shared with people in an accepted collaboration.</p></div>
        <label className="contact-input"><span>Email or Instagram handle</span><input value={mine} onChange={e => setMine(e.target.value)} placeholder="you@example.com" /></label>
        <div className="contact-actions"><button className="primary-action" onClick={saveContact}>Save contact</button><button className="quiet-action" onClick={load}>Refresh requests</button></div>
      </article>
      <p role="alert" className="page-message">{msg}</p>
      <div className="section-heading"><div><p className="eyebrow">Your studio inbox</p><h2>Collaboration requests</h2></div></div>
      <div className="request-list">{list.map(r => {
        const sent = r.from_user === userId;
        const acceptedByMe = Boolean(sent ? r.from_terms_accepted_at : r.to_terms_accepted_at);
        const acceptedByOther = Boolean(sent ? r.to_terms_accepted_at : r.from_terms_accepted_at);
        return (
          <article key={r.id} className="request-card">
            <div className="request-card-top"><span className="avatar">{(sent ? "You" : r.profiles?.name ?? "A")[0]}</span><div><b>{sent ? "Your request" : `${r.profiles?.name} wants to collaborate`}</b><small>{r.posts?.type} · Studio request</small></div><span className={`status-pill ${r.status}`}>{r.status}</span></div>
            <p className="request-preview">“{r.posts?.preview}”</p>
            {r.status === "accepted" && <div className="accepted-details">
              <div className="agreement-confirmed"><b>Both collaborators accepted · {r.agreement_version}</b><small>Your acceptance: {new Date(sent ? r.from_terms_accepted_at : r.to_terms_accepted_at).toLocaleString()}</small><small>Their acceptance: {new Date(sent ? r.to_terms_accepted_at : r.from_terms_accepted_at).toLocaleString()}</small></div>
              <p>Contact: {contacts[sent ? r.posts?.author : r.from_user] ?? "not added yet"}</p>
              <Link href={`/chat/${sent ? r.posts?.author : r.from_user}?post=${r.post_id}`} className="text-link">Open conversation →</Link>
            </div>}
            {r.status === "pending" && (
              <section className="agreement-review request-agreement" aria-label="Collaboration terms">
                <div><p className="eyebrow">Review before continuing</p><h3>Collaboration terms · {r.agreement_version}</h3></div>
                <p className="agreement-copy">{r.agreement_terms}</p>
                {acceptedByMe ? <p className="agreement-waiting">You accepted these terms{acceptedByOther ? ". Finishing the agreement…" : ". Waiting for the other collaborator to accept."}</p> : <>
                  <label className="agreement-check"><input type="checkbox" checked={Boolean(termsChecked[r.id])} onChange={event => setTermsChecked(current => ({ ...current, [r.id]: event.target.checked }))} /><span>I’ve reviewed and accept these terms.</span></label>
                  <div className="agreement-actions"><button className="primary-action" disabled={!termsChecked[r.id]} onClick={() => acceptTerms(r.id)}>Accept terms</button>{!sent && <button className="quiet-action" onClick={() => decline(r.id)}>Decline request</button>}</div>
                </>}
              </section>
            )}
          </article>
        );
      })}{!list.length && <article className="empty-state"><span className="empty-note">✦</span><h3>Your next collaboration starts here</h3><p>When someone responds to your work, you’ll find the request here.</p></article>}</div>
    </section>
  );
}
