"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import AudioPlayer from "../../AudioPlayer";
import CollaborationRequestButton from "../../CollaborationRequestButton";
import { ReportContentButton } from "../../SafetyControls";
import { supabase } from "../../../lib/supabase";

type PostData = {
  id: number;
  author: string;
  type: string;
  lang: string;
  preview: string;
  is_teaser: boolean;
  audio_path: string | null;
  audio_teaser_path: string | null;
  teaser_text: string;
  created_at: string;
  profiles?: { name: string; is_open_to_collaborate?: boolean } | null;
  post_bodies?: { body: string } | { body: string }[] | null;
};

function PostDetailView() {
  const { id } = useParams<{ id: string }>();
  const [post, setPost] = useState<PostData | null>(null);
  const [audio, setAudio] = useState("");
  const [userId, setUserId] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      const session = await supabase.auth.getSession();
      const uid = session.data.session?.user.id ?? "";
      if (alive) setUserId(uid);
      const result = await supabase.from("posts")
        .select("*, profiles!posts_author_fkey(name, is_open_to_collaborate), post_bodies(body)")
        .eq("id", id).maybeSingle();
      if (!alive) return;
      if (result.error) return setMessage(result.error.code === "PGRST204" && result.error.message.includes("is_open_to_collaborate")
        ? "Profile setup is incomplete. Apply Supabase migration 202612280009_collaboration_availability.sql, then reload this post. If it is already applied, reload the Supabase API schema."
        : result.error.message);
      if (!result.data) return setMessage("This post could not be found.");
      setPost(result.data as PostData);
      if (result.data.audio_path) {
        const signed = await supabase.storage.from("audio").createSignedUrl(result.data.audio_path, 300);
        if (signed.data?.signedUrl) {
          if (alive) setAudio(signed.data.signedUrl);
        } else if (result.data.is_teaser && result.data.audio_teaser_path) {
          const teaser = await supabase.storage.from("audio").createSignedUrl(result.data.audio_teaser_path, 3600);
          if (alive) setAudio(teaser.data?.signedUrl ?? "");
        }
      }
    })();
    return () => { alive = false; };
  }, [id]);

  const body = Array.isArray(post?.post_bodies) ? post.post_bodies[0]?.body : post?.post_bodies?.body;
  const shownBody = post?.is_teaser && !body ? post.teaser_text : body;

  return (
    <main className="studio-page post-detail-page">
      <Link href="/" className="back-link">← Back to the studio</Link>
      {!post ? <article className="empty-state"><span className="empty-note">♫</span><h2>{message || "Opening this post…"}</h2></article> : <>
        <article className="post-detail-card" data-type={post.type}>
          <header className="post-detail-author"><span className="avatar">{post.profiles?.name?.[0]?.toUpperCase() ?? "H"}</span><div><Link className="post-author" href={`/profile/${post.author}`}>{post.profiles?.name ?? "Half Song creator"}</Link><small>{post.lang} · {new Date(post.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</small></div><span className="chip">{post.type}</span></header>
          <div className="post-detail-body"><h1>{post.preview}</h1>{shownBody && <p>{shownBody}</p>}{post.is_teaser && !body && <small>Only the creator’s selected excerpt is shown. Request to collaborate to access the complete work.</small>}</div>
          {audio && <AudioPlayer src={audio} title={`${post.type} by ${post.profiles?.name ?? "a creator"}`} />}
          <footer className="post-detail-actions">{post.author !== userId && userId && <><CollaborationRequestButton postId={post.id} creatorOpen={post.profiles?.is_open_to_collaborate !== false} /><ReportContentButton target={{ postId: post.id }} label="Report post" /></>}<p role="status" className="page-message">{message}</p></footer>
        </article>
      </>}
    </main>
  );
}

export default function PostDetailPage() {
  return <Suspense fallback={<main className="studio-page"><article className="empty-state">Opening this post…</article></main>}><PostDetailView /></Suspense>;
}
