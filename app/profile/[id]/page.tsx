"use client";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "../../../lib/supabase";
import SafetyControls from "../../SafetyControls";
import AudioPlayer from "../../AudioPlayer";
import CollaborationRequestButton from "../../CollaborationRequestButton";

type WorkSample = { title: string; url: string; description: string };

const tagFields = [
  { key: "skill_tags", label: "Skills & craft", hint: "Songwriting, vocals, production…", suggestions: ["Lyrics", "Songwriting", "Vocals", "Composition", "Music production", "Mixing", "Shayari"] },
  { key: "instruments", label: "Instruments", hint: "Guitar, piano…", suggestions: ["Guitar", "Piano", "Keyboard", "Drums", "Bass", "Ukulele", "Tabla"] },
  { key: "genres", label: "Genres", hint: "Indie, hip hop…", suggestions: ["Indie", "Pop", "Hip hop", "R&B", "Rock", "Folk", "Classical", "Electronic"] },
  { key: "collaboration_preferences", label: "Collaboration preferences", hint: "Remote, co-writing…", suggestions: ["Remote collaboration", "In-person sessions", "Co-writing", "Open to feedback", "Looking for a vocalist", "Looking for a producer"] },
] as const;

function cleanTags(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function TagField({ field, value, onChange }: { field: (typeof tagFields)[number]; value: string[]; onChange: (next: string[]) => void }) {
  const [draft, setDraft] = useState("");
  function add(raw: string) {
    const next = raw.trim().replace(/\s+/g, " ").slice(0, 40);
    if (next && !value.some(item => item.toLowerCase() === next.toLowerCase()) && value.length < 12) onChange([...value, next]);
    setDraft("");
  }
  return <fieldset className="portfolio-tag-field">
    <legend>{field.label}</legend>
    <div className="portfolio-tag-list">{value.map(item => <span className="portfolio-tag" key={item}>{item}<button type="button" aria-label={`Remove ${item}`} onClick={() => onChange(value.filter(tag => tag !== item))}>×</button></span>)}</div>
    <div className="portfolio-tag-entry"><input value={draft} maxLength={40} placeholder={field.hint} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === "Enter" || event.key === ",") { event.preventDefault(); add(draft); } }} /><button type="button" onClick={() => add(draft)} disabled={!draft.trim() || value.length >= 12}>Add</button></div>
    <div className="portfolio-suggestions">{field.suggestions.filter(item => !value.includes(item)).slice(0, 6).map(item => <button type="button" key={item} onClick={() => add(item)}>+ {item}</button>)}</div>
  </fieldset>;
}

function View() {
  const { id } = useParams<{ id: string }>();
  const [p, setP] = useState<any>(null);
  const [posts, setPosts] = useState<any[]>([]);
  const [me, setMe] = useState("");
  const [edit, setEdit] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const [relationship, setRelationship] = useState<{ status: "pending" | "accepted"; postId: number } | null>(null);

  async function load() {
    const s = await supabase.auth.getSession();
    const currentUser = s.data.session?.user.id ?? "";
    setMe(currentUser);
    if (currentUser && currentUser !== id) {
      const block = await supabase.from("user_blocks").select("blocked_id").eq("blocker_id", currentUser).eq("blocked_id", id).maybeSingle();
      setBlocked(Boolean(block.data));
    } else setBlocked(false);
    const a = await supabase.from("profiles").select("*").eq("id", id).maybeSingle();
    setP(a.data);
    if (!a.data) return setMsg("Profile not found, or you're logged out.");
    const [b, requests] = await Promise.all([
      supabase.from("posts").select("*").eq("author", id).order("created_at", { ascending: false }),
      currentUser && currentUser !== id
        ? supabase.from("requests").select("id, post_id, from_user, status, posts(author)").in("status", ["pending", "accepted"])
        : Promise.resolve({ data: [], error: null }),
    ]);
    const creatorPosts = b.data ?? [];
    const acceptedPostIds = new Set((requests.data ?? []).filter(request => {
      const post = Array.isArray(request.posts) ? request.posts[0] : request.posts;
      return request.status === "accepted" && ((request.from_user === currentUser && post?.author === id) || (request.from_user === id && post?.author === currentUser));
    }).map(request => Number(request.post_id)));
    const displayPosts = creatorPosts.map(post => ({
      ...post,
      _hasFullAccess: !post.is_teaser || currentUser === id || acceptedPostIds.has(Number(post.id)),
      _displayAudioPath: !post.audio_path ? null
        : !post.is_teaser || currentUser === id || acceptedPostIds.has(Number(post.id)) ? post.audio_path
          : post.audio_teaser_path,
    }));
    setPosts(displayPosts);
    const audioPaths = displayPosts.map(post => post._displayAudioPath).filter((path): path is string => Boolean(path));
    if (audioPaths.length) {
      const signed = await supabase.storage.from("audio").createSignedUrls(audioPaths, 300);
      setAudioUrls(Object.fromEntries((signed.data ?? []).map(item => [item.path, item.signedUrl]).filter((entry): entry is [string, string] => Boolean(entry[0] && entry[1]))));
    } else setAudioUrls({});
    if (!requests.error && currentUser && currentUser !== id) {
      const matching = (requests.data ?? []).filter(request => {
        const post = Array.isArray(request.posts) ? request.posts[0] : request.posts;
        return (request.from_user === currentUser && post?.author === id) || (request.from_user === id && post?.author === currentUser);
      });
      const current = matching.find(request => request.status === "accepted") ?? matching.find(request => request.status === "pending");
      setRelationship(current ? { status: current.status as "pending" | "accepted", postId: current.post_id } : null);
    } else setRelationship(null);
  }
  useEffect(() => { load(); }, [id]);

  async function save() {
    const samples = (edit.work_samples as WorkSample[]).map(sample => ({ title: sample.title.trim(), url: sample.url.trim(), description: sample.description.trim() })).filter(sample => sample.title || sample.url || sample.description);
    if (samples.length > 6) return setMsg("Add up to 6 work examples.");
    for (const sample of samples) {
      if (!sample.title || !sample.url) return setMsg("Each work example needs a title and link.");
      try {
        const url = new URL(sample.url);
        if (url.protocol !== "https:" && url.protocol !== "http:") return setMsg("Work links must start with http:// or https://.");
      } catch { return setMsg("Add a valid link for each work example."); }
    }
    let avatar_path = p.avatar_path;
    if (edit.file) {
      if (edit.file.size > 2 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(edit.file.type)) return setMsg("Choose a JPG, PNG, or WebP profile photo under 2 MB.");
      avatar_path = `${me}/${Date.now()}`;
      const up = await supabase.storage.from("avatars").upload(avatar_path, edit.file);
      if (up.error) return setMsg(up.error.message);
    }
    const { error } = await supabase.from("profiles")
      .update({
        name: edit.name.trim() || p.name,
        username: edit.username.trim().toLowerCase() || null,
        bio: edit.bio,
        avatar_path,
        skill_tags: edit.skill_tags,
        instruments: edit.instruments,
        genres: edit.genres,
        collaboration_preferences: edit.collaboration_preferences,
        work_samples: samples,
        is_open_to_collaborate: edit.is_open_to_collaborate,
      })
      .eq("id", me);
    if (error) return setMsg(error.code === "42501" ? "Profile save permissions are missing. Apply Supabase migrations 202612280008 and 202612280009, then try again." : error.code === "23505" ? "Username taken." : error.code === "23514" && error.message.toLowerCase().includes("username") ? "Username: 3-20 letters, numbers, _ or ." : error.message);
    setEdit(null);
    setMsg("");
    load();
  }

  if (!p) return <p className="p-6">{msg || "Loading…"}</p>;
  const pic = p.avatar_path && supabase.storage.from("avatars").getPublicUrl(p.avatar_path).data.publicUrl;
  const stats = [[posts.length, "posts"], [posts.filter(x => x.type !== "Beat").length, "writings"], [posts.filter(x => x.audio_path).length, "tunes"]];

  if (blocked) return <main className="studio-page profile-page"><div className="safety-blocked-state"><span aria-hidden="true">⊘</span><h1>You blocked {p.name}</h1><p>Their profile and posts are hidden from you. You can unblock them from here.</p><SafetyControls userId={me} peerId={id} peerName={p.name} onBlockedChange={setBlocked} /></div></main>;

  const isOpen = p.is_open_to_collaborate !== false;
  const visibleTags = [
    ["Skills & craft", cleanTags(p.skill_tags)],
    ["Instruments", cleanTags(p.instruments)],
    ["Genres", cleanTags(p.genres)],
    ["Collaboration preferences", cleanTags(p.collaboration_preferences)],
  ].filter(([, values]) => (values as string[]).length > 0);

  return (
    <main className="studio-page profile-page">
      <header className="creator-hero">
        <div className="creator-portrait-wrap">{pic ? <img src={pic} alt={`${p.name}'s profile`} className="creator-portrait" /> : <span className="creator-portrait-fallback" aria-hidden="true">{p.name?.[0]?.toUpperCase() ?? "H"}</span>}
          <span className={`creator-status ${isOpen ? "is-open" : "is-closed"}`}><i />{isOpen ? "Open to collaborate" : "Not taking requests"}</span>
        </div>
        <div className="creator-identity">
          <p className="eyebrow">Creator profile</p>
          <h1>{p.name}</h1>
          {p.username && <p className="creator-handle">@{p.username}</p>}
          <span className="creator-craft">{p.role || "Independent creator"}</span>
          <p className="creator-bio">{p.bio?.trim() || (me === id ? "Add a short introduction to help collaborators know what you create." : "This creator hasn’t added an introduction yet.")}</p>
          <div className="creator-stats" aria-label="Portfolio activity">{stats.map(([n, label]) => <div key={label}><b>{n}</b><span>{label}</span></div>)}</div>
          <div className="creator-hero-actions">
            {me === id ? !edit && <button className="primary-action" onClick={() => setEdit({ name: p.name, username: p.username ?? "", bio: p.bio ?? "", skill_tags: cleanTags(p.skill_tags), instruments: cleanTags(p.instruments), genres: cleanTags(p.genres), collaboration_preferences: cleanTags(p.collaboration_preferences), work_samples: Array.isArray(p.work_samples) ? p.work_samples : [], is_open_to_collaborate: isOpen })}>Edit profile <span aria-hidden="true">→</span></button>
              : relationship?.status === "accepted" ? <Link className="primary-action" href={`/chat/${id}?post=${relationship.postId}`}>Open studio chat <span aria-hidden="true">→</span></Link>
              : relationship?.status === "pending" ? <Link className="primary-action is-pending" href="/?tab=requests">Request pending <span aria-hidden="true">↗</span></Link>
              : isOpen && posts.length > 0 ? <a className="primary-action" href="#profile-posts">Explore work & collaborate <span aria-hidden="true">↓</span></a>
              : <span className="creator-action-note">{!isOpen ? "This creator isn’t taking collaboration requests right now." : "This creator hasn’t shared a project to request yet."}</span>}
            {me && me !== id && <SafetyControls userId={me} peerId={id} peerName={p.name} onBlockedChange={setBlocked} />}
          </div>
        </div>
      </header>
      {edit && (
        <article className="edit-profile-card">
          <div className="section-heading"><div><p className="eyebrow">Make it yours</p><h2>Edit profile</h2></div><button className="quiet-action" onClick={() => setEdit(null)}>Cancel</button></div>
          <label className="form-field"><span>Profile photo <small>(up to 2 MB)</small></span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setEdit({ ...edit, file: e.target.files?.[0] })} /></label>
          {["name", "username", "bio"].map(k => <label className="form-field" key={k}><span>{k === "name" ? "Name" : k === "username" ? "Username" : "Bio"}</span><input placeholder={k === "username" ? "your.name" : k} maxLength={k === "bio" ? 300 : 40} value={edit[k]} onChange={e => setEdit({ ...edit, [k]: e.target.value })} /></label>)}
          <label className={`creator-availability-toggle ${edit.is_open_to_collaborate ? "is-open" : ""}`}><span className="creator-toggle-copy"><b>Open to collaboration</b><small>{edit.is_open_to_collaborate ? "Creators can request to work with you." : "Your profile stays visible, but new requests are paused."}</small></span><input type="checkbox" checked={edit.is_open_to_collaborate} onChange={event => setEdit({ ...edit, is_open_to_collaborate: event.target.checked })} /><span className="creator-switch" aria-hidden="true" /></label>
          <div className="portfolio-editor"><div><p className="eyebrow">Your creator profile</p><h3>What do you bring to a collaboration?</h3><p>Choose suggestions or add your own. You can add up to 12 tags in each section.</p></div>{tagFields.map(field => <TagField key={field.key} field={field} value={edit[field.key]} onChange={next => setEdit({ ...edit, [field.key]: next })} />)}</div>
          <section className="portfolio-samples-editor"><div className="section-heading"><div><p className="eyebrow">Show your work</p><h3>Past work examples</h3><p>Add links to tracks, writing, performances, or other projects.</p></div><button type="button" className="quiet-action" disabled={edit.work_samples.length >= 6} onClick={() => setEdit({ ...edit, work_samples: [...edit.work_samples, { title: "", url: "", description: "" }] })}>+ Add example</button></div>
            {edit.work_samples.map((sample: WorkSample, index: number) => <div className="portfolio-sample-edit" key={index}><div className="portfolio-sample-heading"><b>Example {index + 1}</b><button type="button" className="quiet-action" onClick={() => setEdit({ ...edit, work_samples: edit.work_samples.filter((_: WorkSample, i: number) => i !== index) })}>Remove</button></div><label className="form-field"><span>Title</span><input maxLength={80} placeholder="Midnight Demo — vocals and lyrics" value={sample.title} onChange={event => setEdit({ ...edit, work_samples: edit.work_samples.map((item: WorkSample, i: number) => i === index ? { ...item, title: event.target.value } : item) })} /></label><label className="form-field"><span>Link</span><input type="url" maxLength={500} placeholder="https://…" value={sample.url} onChange={event => setEdit({ ...edit, work_samples: edit.work_samples.map((item: WorkSample, i: number) => i === index ? { ...item, url: event.target.value } : item) })} /></label><label className="form-field"><span>What did you make? <small>(optional)</small></span><input maxLength={140} placeholder="Lyrics, beat, vocals…" value={sample.description} onChange={event => setEdit({ ...edit, work_samples: edit.work_samples.map((item: WorkSample, i: number) => i === index ? { ...item, description: event.target.value } : item) })} /></label></div>)}
          </section>
          <button className="primary-action" onClick={save}>Save profile changes</button>
        </article>
      )}
      <p role="alert" className="page-message">{msg}</p>
      <section className="creator-details" aria-label="Creator skills and preferences"><div className="section-heading"><div><p className="eyebrow">At a glance</p><h2>How they create</h2></div></div>{visibleTags.length ? <div className="creator-details-grid">{visibleTags.map(([label, values]) => <div className="creator-detail-row" key={label as string}><h3>{label}</h3><div className="creator-tag-list">{(values as string[]).map(value => <span className="creator-tag" key={value}>{value}</span>)}</div></div>)}</div> : <div className="creator-empty-inline"><span aria-hidden="true">✦</span><p>{me === id ? "Add your skills, instruments, genres, and preferences to help collaborators find their fit." : "This creator hasn’t added their skills and preferences yet."}</p>{me === id && !edit && <button className="quiet-action" onClick={() => setEdit({ name: p.name, username: p.username ?? "", bio: p.bio ?? "", skill_tags: [], instruments: [], genres: [], collaboration_preferences: [], work_samples: [], is_open_to_collaborate: isOpen })}>Add creator details</button>}</div>}</section>
      <section className="creator-work-section" id="profile-posts"><div className="section-heading"><div><p className="eyebrow">Proof of work</p><h2>Studio posts</h2></div>{me === id && <Link className="quiet-action" href="/?tab=new">+ New post</Link>}</div>
        {posts.length ? <div className="creator-post-grid">{posts.map(post => <article className="creator-post-card" key={post.id} data-type={post.type}><div className="creator-post-meta"><span className="chip">{post.type}</span><span>{post.lang}</span><time dateTime={post.created_at}>{new Date(post.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</time></div><Link href={`/post/${post.id}`} className="creator-post-title">{post.preview}<span aria-hidden="true">↗</span></Link>{post.is_teaser && !post._hasFullAccess && <span className="creator-teaser-note">Selected excerpt · Request to collaborate for the complete work</span>}{post._displayAudioPath && audioUrls[post._displayAudioPath] && <AudioPlayer src={audioUrls[post._displayAudioPath]} title={post.preview} compact />}{post.audio_path && !post._displayAudioPath && <p className="creator-post-audio-note">The creator hasn’t prepared an audio excerpt for this older locked teaser.</p>}{post._displayAudioPath && !audioUrls[post._displayAudioPath] && <p className="creator-post-audio-note">Audio preview is unavailable right now.</p>}{me && me !== id && isOpen && !relationship && <CollaborationRequestButton postId={post.id} />}</article>)}</div> : <div className="creator-empty-state"><span aria-hidden="true">♫</span><h3>{me === id ? "Your portfolio starts with a post" : "No studio posts yet"}</h3><p>{me === id ? "Share a lyric, poem, beat, or rough demo. Your posts will appear here with playable audio previews." : "When this creator shares lyrics or audio, their work will appear here."}</p>{me === id && <Link className="primary-action" href="/?tab=new">Create your first post <span aria-hidden="true">→</span></Link>}</div>}
      </section>
      {Array.isArray(p.work_samples) && p.work_samples.length > 0 && <section className="creator-work-section"><div className="section-heading"><div><p className="eyebrow">More work</p><h2>Selected examples</h2></div></div><div className="creator-work-grid">{p.work_samples.map((sample: WorkSample, index: number) => <a className="creator-work-card" href={sample.url} target="_blank" rel="noreferrer" key={`${sample.url}-${index}`}><span className="creator-work-icon" aria-hidden="true">↗</span><strong>{sample.title}</strong>{sample.description && <p>{sample.description}</p>}<small>Open example</small></a>)}</div></section>}
    </main>
  );
}

export default function Page() {
  return <Suspense><View /></Suspense>;
}
