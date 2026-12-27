"use client";
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

const box = "w-full border rounded p-2";
const btn = "border rounded p-2 font-semibold";

export default function Feed({ userId }: { userId: string }) {
  const [posts, setPosts] = useState<any[]>([]);
  const [type, setType] = useState("Lyrics");
  const [lang, setLang] = useState("");
  const [text, setText] = useState("");
  const [teaser, setTeaser] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const { data, error } = await supabase
      .from("posts")
      .select("*, profiles!posts_author_fkey(name), post_bodies(body)")
      .order("created_at", { ascending: false });
    if (error) setMsg(error.message);
    else setPosts(data);
  }

  useEffect(() => { load(); }, []);

  async function publish() {
    const body = text.trim();
    if (!body) return setMsg("Write something first.");
    setBusy(true);
    setMsg("");
    const preview = teaser ? body.split("\n")[0].slice(0, 40) + "…" : body;
    const { data, error } = await supabase
      .from("posts")
      .insert({ type, lang: lang.trim() || "Any", preview, is_teaser: teaser })
      .select("id")
      .single();
    if (error) setMsg(error.message);
    else {
      const res = await supabase.from("post_bodies").insert({ post_id: data.id, body });
      if (res.error) {
        await supabase.from("posts").delete().eq("id", data.id);
        setMsg(res.error.message);
      } else {
        setText("");
        await load();
      }
    }
    setBusy(false);
  }
  async function ask(postId: number) {
    const { error } = await supabase.from("requests").insert({ post_id: postId });
    setMsg(!error ? "Request sent." : error.code === "23505" ? "You already asked." : error.message);
  }

  return (
    <div className="space-y-3">
      <select className={box} value={type} onChange={e => setType(e.target.value)}>
        <option>Lyrics</option><option>Beat</option><option>Shayari</option><option>Poem</option>
      </select>
      <input className={box} placeholder="Language" value={lang} onChange={e => setLang(e.target.value)} />
      <textarea className={box} rows={5} placeholder="Your words, or describe your beat" value={text} onChange={e => setText(e.target.value)} />
      <label className="block">
        <input type="checkbox" checked={teaser} onChange={e => setTeaser(e.target.checked)} /> Show only a teaser
      </label>
      <button className={btn} onClick={publish} disabled={busy}>{busy ? "Posting…" : "Post"}</button>
      <p role="alert">{msg}</p>

      {posts.map(p => {
        const full = Array.isArray(p.post_bodies) ? p.post_bodies[0]?.body : p.post_bodies?.body;
        return (
          <article key={p.id} className="border rounded p-3">
            <small>{p.profiles?.name}{p.author === userId && " (you)"}, {p.type}, {p.lang}</small>
            <p className="whitespace-pre-wrap">{full ?? p.preview}</p>
                        {p.author !== userId && <button className={btn} onClick={() => ask(p.id)}>Request to collaborate</button>}
          </article>
        );
      })}
    </div>
  );
}