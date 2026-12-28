"use client";
import Tabs from "../../Tabs";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { supabase } from "../../../lib/supabase";

function ProfileView() {
  const { id } = useParams<{ id: string }>();
  const [profile, setProfile] = useState<any>(null);
  const [posts, setPosts] = useState<any[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [me, setMe] = useState("");
  const [bio, setBio] = useState("");
  const [msg, setMsg] = useState("Loading…");

  useEffect(() => {
    (async () => {
      const s = await supabase.auth.getSession();
      if (!s.data.session) return setMsg("Log in from the home page first.");
      setMe(s.data.session.user.id);
      const p = await supabase.from("profiles").select("*").eq("id", id).maybeSingle();
      if (!p.data) return setMsg(p.error?.message ?? "Profile not found.");
      setProfile(p.data);
      setBio(p.data.bio ?? "");
      setMsg("");
      const res = await supabase.from("posts").select("*").eq("author", id).order("created_at", { ascending: false });
      setPosts(res.data ?? []);
      const paths = (res.data ?? []).map(x => x.audio_path).filter(Boolean);
      if (paths.length) {
        const signed = await supabase.storage.from("audio").createSignedUrls(paths, 3600);
        setUrls(Object.fromEntries((signed.data ?? []).map(u => [u.path, u.signedUrl])));
      }
    })();
  }, [id]);

  async function save() {
    const { error } = await supabase.from("profiles").update({ bio }).eq("id", me);
    setMsg(error ? error.message : "Saved.");
  }

  return (
    <main className="max-w-md mx-auto p-6 pb-28 space-y-3">
      {me && <Tabs userId={me} active={me === id ? "profile" : ""} />}
      {profile && (
        <>
          <header className="flex flex-col items-center gap-2 text-center">
            <span className="avatar text-2xl" style={{ width: "5rem", height: "5rem" }}>{profile.name?.[0]?.toUpperCase()}</span>
            <h1 className="text-3xl font-bold">{profile.name}</h1>
            <span className="chip">{profile.role}</span>
          </header>
          {me === id ? (
            <>
              <textarea className="w-full border rounded p-2" maxLength={300} placeholder="About you: genres, instruments, languages" value={bio} onChange={e => setBio(e.target.value)} />
              <button className="border rounded p-2 font-semibold" onClick={save}>Save bio</button>
            </>
          ) : <p>{profile.bio}</p>}
          {posts.map(p => (
              <article key={p.id} data-type={p.type}>
              <small>{p.type}, {p.lang}</small>
              <p className="whitespace-pre-wrap">{p.preview}</p>
              {urls[p.audio_path] && <audio controls src={urls[p.audio_path]} className="w-full my-2" />}
            </article>
          ))}
        </>
      )}
      <p role="alert">{msg}</p>
    </main>
  );
}

export default function Profile() {
  return (
    <Suspense fallback={<p className="p-6">Loading…</p>}>
      <ProfileView />
    </Suspense>
  );
}