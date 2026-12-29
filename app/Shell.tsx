"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

const links = [
  ["/", "Feed", "◉", "feed"],
  ["/?tab=new", "New post", "＋", "new"],
  ["/?tab=requests", "Requests", "✉", "requests"],
];

export default function Sidebar() {
  const path = usePathname();
  const query = useSearchParams();
  const [uid, setUid] = useState("");
  const [chats, setChats] = useState<any[]>([]);
  const [unreadByPeer, setUnreadByPeer] = useState<Record<string, number>>({});
  const [hasPendingRequest, setHasPendingRequest] = useState(false);
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState("");

  useEffect(() => {
    let saved = "";
    try { saved = localStorage.getItem("theme") ?? ""; } catch {}
    setTheme(saved || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
    const { data } = supabase.auth.onAuthStateChange((_, s) => setUid(s?.user.id ?? ""));
    supabase.auth.getSession().then(({ data: session }) => setUid(session.session?.user.id ?? ""));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!theme) return;
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("theme", theme); } catch {}
  }, [theme]);

  useEffect(() => {
    setOpen(false);
    if (!uid) return;
    let active = true;
    async function refreshSidebar() {
      await supabase.from("messages").update({ delivered_at: new Date().toISOString() }).eq("recipient", uid).is("delivered_at", null);
      const [accepted, pending, unread, mutes, blocks] = await Promise.all([
        supabase.from("requests").select("from_user, posts(author)").eq("status", "accepted"),
        supabase.from("requests").select("from_user, posts(author)").eq("status", "pending"),
        supabase.from("messages").select("sender").eq("recipient", uid).is("read_at", null),
        supabase.from("conversation_mutes").select("peer_id").eq("user_id", uid),
        supabase.from("user_blocks").select("blocked_id").eq("blocker_id", uid),
      ]);
      if (!active) return;
      const mutedPeers = new Set((mutes.data ?? []).map(row => row.peer_id));
      const blockedPeers = new Set((blocks.data ?? []).map(row => row.blocked_id));
      const acceptedRows = accepted.data ?? [];
      const ids = [...new Set(acceptedRows.map((request: any) => {
        const post = Array.isArray(request.posts) ? request.posts[0] : request.posts;
        return request.from_user === uid ? post?.author : request.from_user;
      }).filter((peerId: unknown): peerId is string => typeof peerId === "string" && peerId !== uid && !blockedPeers.has(peerId)))];
      const profiles = ids.length ? await supabase.from("profiles").select("id, name, avatar_path").in("id", ids) : { data: [] };
      const recentMessages = await supabase.from("messages")
        .select("sender, recipient, created_at")
        .or(`sender.eq.${uid},recipient.eq.${uid}`)
        .order("created_at", { ascending: false })
        .limit(1000);
      if (!active) return;
      const lastActivity: Record<string, number> = {};
      for (const message of recentMessages.data ?? []) {
        const peerId = message.sender === uid ? message.recipient : message.sender;
        if (peerId && lastActivity[peerId] === undefined) lastActivity[peerId] = new Date(message.created_at).getTime();
      }
      setChats([...(profiles.data ?? [])].sort((a, b) => (lastActivity[b.id] ?? 0) - (lastActivity[a.id] ?? 0) || a.name.localeCompare(b.name)));
      setHasPendingRequest((pending.data ?? []).some((request: any) => {
        const post = Array.isArray(request.posts) ? request.posts[0] : request.posts;
        return request.from_user !== uid && post?.author === uid && !blockedPeers.has(request.from_user);
      }));
      const counts: Record<string, number> = {};
      for (const message of unread.data ?? []) {
        if (mutedPeers.has(message.sender) || blockedPeers.has(message.sender)) continue;
        counts[message.sender] = (counts[message.sender] ?? 0) + 1;
      }
      setUnreadByPeer(counts);
    }
    void refreshSidebar();
    const channel = supabase.channel(`sidebar-activity:${uid}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "requests" }, () => { void refreshSidebar(); })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `recipient=eq.${uid}` }, () => { void refreshSidebar(); })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `sender=eq.${uid}` }, () => { void refreshSidebar(); })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages", filter: `recipient=eq.${uid}` }, () => { void refreshSidebar(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "conversation_mutes" }, () => { void refreshSidebar(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "user_blocks" }, () => { void refreshSidebar(); })
      .subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [uid, path]);

  if (!uid) return null;
  const activeTab = query.get("tab") ?? "feed";
  const navLinks = [...links, [`/profile/${uid}`, "Profile", "♙", "profile"]];
  const isCurrent = (key: string, href: string) =>
    key === "profile" ? path === href : path === "/" && activeTab === key;

  return (
    <>
      <header className="mobile-header">
        <Link href="/" className="brand-lockup"><span className="brand-mark"><img src="/halfsong-logo.png" alt="" /></span><span>Half Song</span></Link>
        <button className="mobile-chat-button" aria-label="Open chats" onClick={() => setOpen(true)}>☏</button>
      </header>
      {open && <button aria-label="Close navigation" className="shade" onClick={() => setOpen(false)} />}
      <aside className={`side ${open ? "open" : ""}`}>
        <Link href="/" className="brand-lockup side-brand"><span className="brand-mark"><img src="/halfsong-logo.png" alt="" /></span><span>Half Song</span></Link>
        <nav className="side-links" aria-label="Main navigation">
          {navLinks.map(([href, name, icon, key]) => (
            <Link key={name} href={href} className={isCurrent(key, href) ? "active" : ""} onClick={() => setOpen(false)}>
              <span className="nav-icon" aria-hidden="true">{icon}</span><span>{name}</span>
              {key === "requests" && hasPendingRequest && <span className="nav-dot" aria-label="Pending collaboration requests" />}
            </Link>
          ))}
          <Link href="/about" className={path === "/about" ? "active" : ""} onClick={() => setOpen(false)}><span className="nav-icon" aria-hidden="true">ⓘ</span><span>About us</span></Link>
        </nav>
        <section className="side-chats">
          <p className="side-section-label">Your conversations</p>
          {chats.map(c => <Link key={c.id} href={`/chat/${c.id}`} onClick={() => setOpen(false)}>{c.avatar_path ? <img src={supabase.storage.from("avatars").getPublicUrl(c.avatar_path).data.publicUrl} alt="" className="avatar" /> : <span className="avatar">{c.name[0]}</span>}<span className={`side-chat-name ${unreadByPeer[c.id] > 0 ? "has-unread" : ""}`}>{c.name}</span>{unreadByPeer[c.id] > 0 && <span className="chat-unread-badge" aria-label={`${unreadByPeer[c.id]} unread messages`}>{unreadByPeer[c.id]}</span>}</Link>)}
          {!chats.length && <small>Accepted collaborations appear here.</small>}
        </section>
        <div className="side-footer">
          <button
            type="button"
            className="theme-toggle"
            role="switch"
            aria-checked={theme === "dark"}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            <span className="theme-toggle-copy">
              <span className="theme-toggle-title">Appearance</span>
              <span className="theme-toggle-value">{theme === "dark" ? "Dark mode" : "Light mode"}</span>
            </span>
            <span className={`theme-toggle-track ${theme === "dark" ? "is-dark" : ""}`} aria-hidden="true">
              <span className="theme-toggle-symbol theme-sun">☼</span>
              <span className="theme-toggle-symbol theme-moon">☾</span>
              <span className="theme-toggle-knob" />
            </span>
          </button>
          <button className="logout-button" onClick={async () => { await supabase.auth.signOut(); window.location.href = "/"; }}>Log out</button>
        </div>
      </aside>
      <nav className="tabs" aria-label="Main navigation">
        {navLinks.map(([href, name, icon, key]) => (
          <Link key={name} href={href} className={isCurrent(key, href) ? "on" : ""}>
            <span className="tab-icon" aria-hidden="true">{icon}</span><span>{name}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}
