"use client";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { supabase } from "../../../lib/supabase";

function Chat() {
  const { id } = useParams<{ id: string }>();
  const query = useSearchParams();
  const [list, setList] = useState<any[]>([]);
  const [works, setWorks] = useState<any[]>([]);
  const [work, setWork] = useState(query.get("post") ?? "");
  const [me, setMe] = useState("");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState("");

  async function load() {
    const s = await supabase.auth.getSession();
    if (!s.data.session) return setMsg("Log in from the home page first.");
    const uid = s.data.session.user.id;
    setMe(uid);
    const r = await supabase.from("requests").select("post_id, from_user, posts(type, preview, author)").eq("status", "accepted");
    const mine = (r.data ?? []).filter((x: any) =>
      (x.from_user === uid && x.posts?.author === id) || (x.from_user === id && x.posts?.author === uid));
    setWorks(mine);
    setWork(w => w || String(mine[0]?.post_id ?? ""));
    const m = await supabase.from("messages").select("*")
      .or(`and(sender.eq.${uid},recipient.eq.${id}),and(sender.eq.${id},recipient.eq.${uid})`)
      .order("id");
    if (m.error) setMsg(m.error.message);
    else setList(m.data);
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [id]);

  const label = (postId: number) => {
    const w = works.find(x => x.post_id === postId);
    return w ? `${w.posts.type}: ${w.posts.preview.slice(0, 30)}` : "Earlier message";
  };

  async function send() {
    if (!text.trim() || !work) return;
    const { error } = await supabase.from("messages").insert({ recipient: id, post_id: Number(work), body: text.trim() });
    if (error) setMsg(error.message);
    else { setText(""); setMsg(""); load(); }
  }

  return (
    <main className="max-w-md mx-auto p-6 space-y-3">
      <Link href="/" className="underline">← Home</Link>
        {list.map(m => (
        <div key={m.id} className={`bubble ${m.sender === me ? "mine" : ""}`}>
          <small className="block opacity-70">Re: {label(m.post_id)}</small>
          <p className="whitespace-pre-wrap">{m.body}</p>
        </div>
        ))}
      <label className="block">Talking about
        <select className="w-full border rounded p-2" value={work} onChange={e => setWork(e.target.value)}>
          {works.map(w => <option key={w.post_id} value={w.post_id}>{label(w.post_id)}</option>)}
        </select>
      </label>
      <input className="w-full border rounded p-2" maxLength={1000} placeholder="Message" value={text}
        onChange={e => setText(e.target.value)} onKeyDown={e => e.key === "Enter" && send()} />
      <button className="border rounded p-2 font-semibold" onClick={send}>Send</button>
      <p role="alert">{msg}</p>
    </main>
  );
}

export default function Page() {
  return <Suspense fallback={<p className="p-6">Loading…</p>}><Chat /></Suspense>;
}