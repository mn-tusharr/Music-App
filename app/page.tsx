"use client";
import Feed from "./Feed";
import Tabs from "./Tabs";
import Link from "next/link";
import Requests from "./Requests";
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

const box = "w-full border rounded p-2";
const btn = "border rounded p-2 font-semibold";

export default function Home() {
  const [userId, setUserId] = useState("");
  const [profile, setProfile] = useState<{ name: string; role: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState("I write lyrics or shayari");
  const [msg, setMsg] = useState("");
  const [tab, setTab] = useState("feed");

  async function load() {
    const { data } = await supabase.auth.getSession();
    const id = data.session?.user.id ?? "";
    setUserId(id);
    if (id) {
      const res = await supabase.from("profiles").select("name, role").eq("id", id).maybeSingle();
      if (res.error) setMsg(res.error.message);
      setProfile(res.data);
    } else setProfile(null);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t) setTab(t);
  }, []);

  async function auth(mode: "up" | "in") {
    setMsg("");
    const creds = { email, password };
    const { error } = mode === "up"
      ? await supabase.auth.signUp(creds)
      : await supabase.auth.signInWithPassword(creds);
    if (error) setMsg(error.message);
    else load();
  }

  async function createProfile() {
    if (!name.trim()) return setMsg("Enter your name.");
    const { error } = await supabase.from("profiles").insert({ id: userId, name: name.trim(), role });
    if (error) setMsg(error.message);
    else { setMsg(""); load(); }
  }

  if (loading) return <main className="max-w-md mx-auto p-6 pb-28 space-y-3">Loading…</main>;

  return (
    <main className="max-w-md mx-auto p-6 pb-28 space-y-3">
      <h1 className="text-2xl font-bold">Half Song</h1>

      {!userId ? (
        <>
          <input className={box} placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} />
          <input className={box} type="password" placeholder="Password (6+ characters)" value={password} onChange={e => setPassword(e.target.value)} />
          <button className={btn} onClick={() => auth("up")}>Sign up</button>{" "}
          <button className={btn} onClick={() => auth("in")}>Log in</button>
        </>
      ) : !profile ? (
        <>
          <input className={box} placeholder="Your name" value={name} onChange={e => setName(e.target.value)} />
          <select className={box} value={role} onChange={e => setRole(e.target.value)}>
            <option>I write lyrics or shayari</option>
            <option>I make music</option>
            <option>Both</option>
          </select>
          <p>You own what you post. Others need your permission to use it, and must credit you.</p>
          <button className={btn} onClick={createProfile}>Agree and create profile</button>
        </>
      ) : (
        <>
          <p>Welcome, {profile.name}</p>
          {tab === "requests" ? <Requests userId={userId} /> : <Feed userId={userId} view={tab} />}
          {tab === "requests" && <button onClick={async () => { await supabase.auth.signOut(); load(); }}>Log out</button>}
          <Tabs userId={userId} active={tab} onPick={setTab} />
        </>
      )}

      <p role="alert">{msg}</p>
    </main>
  );
}