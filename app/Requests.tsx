"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "../lib/supabase";

const btn = "border rounded p-2 font-semibold";

export default function Requests({ userId }: { userId: string }) {
  const [list, setList] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [contacts, setContacts] = useState<Record<string, string>>({});
  const [mine, setMine] = useState("");

  async function load() {
    const { data, error } = await supabase
      .from("requests")
      .select("*, profiles!requests_from_user_fkey(name), posts(type, preview, author)")
      .order("created_at", { ascending: false });
    if (error) setMsg(error.message);
    else setList(data);
    const c = await supabase.from("contacts").select("*");
    if (c.error) return setMsg(c.error.message);
    const map = Object.fromEntries(c.data.map(x => [x.user_id, x.contact]));
    setContacts(map);
    setMine(map[userId] ?? "");
  }
  

  useEffect(() => { load(); }, []);

  async function answer(id: number, status: "accepted" | "declined") {
    const { error } = await supabase.from("requests").update({ status }).eq("id", id);
    if (error) setMsg(error.message);
    else load();
  }

  async function saveContact() {
    if (!mine.trim()) return setMsg("Enter a contact first.");
    const { error } = await supabase.from("contacts").upsert({ user_id: userId, contact: mine.trim() });
    setMsg(error ? error.message : "Contact saved.");
  }

  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">Requests</h2>
      <input className="w-full border rounded p-2" placeholder="Email or Instagram handle" value={mine} onChange={e => setMine(e.target.value)} />
      <small className="block">Shown only to people in an accepted collaboration.</small>
      <button className={btn} onClick={saveContact}>Save contact</button>
      <button className={btn} onClick={load}>Refresh</button>
      <p role="alert">{msg}</p>
      {list.map(r => {
        const sent = r.from_user === userId;
        return (
          <article key={r.id} className="border rounded p-3">
            <p>{sent ? "You asked to collaborate on" : `${r.profiles?.name} wants to collaborate on`} this {r.posts?.type}: “{r.posts?.preview}”</p>
            <small>Status: {r.status}</small>
                {r.status === "accepted" && <Link href={`/chat/${sent ? r.posts?.author : r.from_user}?post=${r.post_id}`} className="underline block">Open chat</Link>}
                {r.status === "accepted" && (
              <p>Contact: {contacts[sent ? r.posts?.author : r.from_user] ?? "not added yet"}</p>
            )}
            {!sent && r.status === "pending" && (
              <div>
                <p>If you accept: equal shares, both credited, no release unless both agree.</p>
                <button className={btn} onClick={() => answer(r.id, "accepted")}>Accept</button>{" "}
                <button className={btn} onClick={() => answer(r.id, "declined")}>Decline</button>
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}