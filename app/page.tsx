"use client";
import Feed from "./Feed";
import Requests from "./Requests";
import AuthAmbient from "./AuthAmbient";
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";

const box = "w-full border rounded p-2";

function HomeView() {
  const [userId, setUserId] = useState("");
  const [profile, setProfile] = useState<{ name: string; role: string } | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState("I write lyrics or shayari");
  const [msg, setMsg] = useState("");
  const [authMode, setAuthMode] = useState<"in" | "up">("in");
  const [resetMode, setResetMode] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const tab = useSearchParams().get("tab") ?? "feed";

  async function load() {
    const { data } = await supabase.auth.getSession();
    const id = data.session?.user.id ?? "";
    setUserId(id);
    if (id) {
      const res = await supabase.from("profiles").select("name, role").eq("id", id).maybeSingle();
      if (res.error) setMsg(res.error.message);
      setProfile(res.data);
    } else setProfile(null);
  }

  useEffect(() => { load(); }, []);

  async function auth(mode: "up" | "in") {
    setMsg("");
    setAuthBusy(true);
    const creds = { email, password };
    const { error } = mode === "up"
      ? await supabase.auth.signUp(creds)
      : await supabase.auth.signInWithPassword(creds);
    setAuthBusy(false);
    if (error) {
      setNeedsConfirmation(error.code === "email_not_confirmed");
      if (error.code === "email_not_confirmed") setMsg("Confirm your email using the link we sent before logging in.");
      else if (error.code === "invalid_credentials") setMsg("That email and password didn’t match. Check them or reset your password.");
      else if (error.status === 429) setMsg("Too many attempts. Wait a little while, then try again.");
      else if (error.code === "user_banned") setMsg("This account is temporarily unavailable. Contact support if you think this is a mistake.");
      else setMsg(error.message);
    }
    else if (mode === "up") {
      const session = await supabase.auth.getSession();
      if (!session.data.session) {
        setNeedsConfirmation(true);
        setMsg("Check your email to confirm your account, then come back to log in. Check spam if it isn’t there.");
      }
      else await load();
    } else await load();
  }

  async function resendConfirmation() {
    if (!email.trim()) return setMsg("Enter the email address you used to sign up.");
    setAuthBusy(true);
    setMsg("");
    const { error } = await supabase.auth.resend({ type: "signup", email: email.trim() });
    setAuthBusy(false);
    setMsg(error ? error.message : "Confirmation email sent. Check your inbox and spam folder.");
  }

  async function sendPasswordReset() {
    if (!email.trim()) return setMsg("Enter your email address first.");
    setMsg("");
    setAuthBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/reset-password`,
    });
    setAuthBusy(false);
    setMsg(error ? error.message : "If an account exists for that email, a password reset link is on its way.");
  }

  async function createProfile() {
    if (!name.trim()) return setMsg("Enter your name.");
    const { error } = await supabase.from("profiles").insert({ id: userId, name: name.trim(), role });
    if (error) setMsg(error.message);
    else { setMsg(""); load(); }
  }

  return (
    <main className={!userId ? "auth-page" : !profile ? "profile-setup-main" : "signed-in-main"}>
      {!userId ? (
        <>
          <AuthAmbient />
          <section className="auth-panel" aria-labelledby="auth-title">
            <div className="auth-card">
              <header className="auth-card-header">
                <div className="auth-brand"><span className="auth-mark"><img src="/halfsong-logo.png" alt="" /></span><span>Half Song</span></div>
                <div className="auth-intro">
                  <p className="auth-eyebrow">The collaboration studio</p>
                  <h1 id="auth-title">{resetMode ? "Reset your password" : authMode === "in" ? "Back to the studio" : "Make something together."}</h1>
                  <p className="auth-subtitle">{resetMode ? "We’ll send you a secure link to choose a new one." : authMode === "in" ? "Pick up where you left off." : "Find your people. Finish what you started."}</p>
                </div>
              </header>

              <form className="auth-form" onSubmit={e => { e.preventDefault(); void (resetMode ? sendPasswordReset() : auth(authMode)); }}>
                <label className="auth-field">
                  <span>Email</span>
                  <input autoComplete="email" type="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} required />
                </label>
                {!resetMode && <div className="auth-password-field">
                  <div className="auth-password-label"><label htmlFor="auth-password">Password</label>{authMode === "in" && <button type="button" className="auth-forgot" onClick={() => { setResetMode(true); setNeedsConfirmation(false); setMsg(""); }}>Forgot password?</button>}</div>
                  <div className="auth-password-wrap">
                    <input id="auth-password" autoComplete={authMode === "in" ? "current-password" : "new-password"} type={showPassword ? "text" : "password"} placeholder="At least 6 characters" value={password} onChange={e => setPassword(e.target.value)} minLength={6} required />
                    <button type="button" className="auth-password-toggle" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(value => !value)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.2-6 9.5-6 9.5 6 9.5 6-3.2 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.6"/>{showPassword && <path d="m4 4 16 16"/>}</svg></button>
                  </div>
                </div>}
                <button className="auth-submit" type="submit" disabled={authBusy}>
                  <span>{authBusy ? "Please wait…" : resetMode ? "Send reset link" : authMode === "in" ? "Log in" : "Create account"}</span><span aria-hidden="true">→</span>
                </button>
                {msg && <p className={`auth-message ${msg.startsWith("If an account") || msg.startsWith("Check your email") || msg.startsWith("Confirmation email sent") ? "is-success" : ""}`} role={msg.startsWith("If an account") || msg.startsWith("Check your email") || msg.startsWith("Confirmation email sent") ? "status" : "alert"}>{msg}</p>}
                {needsConfirmation && <button className="auth-resend" type="button" disabled={authBusy} onClick={() => void resendConfirmation()}>{authBusy ? "Sending…" : "Resend confirmation email"}</button>}
              </form>

              <footer className="auth-footer">
                {resetMode ? <><span>Remembered it?</span><button type="button" onClick={() => { setResetMode(false); setMsg(""); }}>Back to log in</button></> : <><span>{authMode === "in" ? "New here?" : "Already have an account?"}</span><button type="button" onClick={() => { setAuthMode(authMode === "in" ? "up" : "in"); setMsg(""); setNeedsConfirmation(false); }}>{authMode === "in" ? "Create an account" : "Log in"}</button></>}
              </footer>
            </div>
          </section>
        </>
      ) : !profile ? (
        <section className="profile-setup-card">
          <div className="auth-brand"><span className="auth-mark" aria-hidden="true">♫</span><span>Half Song</span></div>
          <p className="auth-eyebrow">Your place in the studio</p>
          <h1>Create your profile</h1>
          <p className="auth-subtitle">Let other creators know what you bring to a song.</p>
          <label className="auth-field"><span>Your name</span><input placeholder="How should we call you?" value={name} onChange={e => setName(e.target.value)} /></label>
          <label className="auth-field"><span>Your craft</span><select value={role} onChange={e => setRole(e.target.value)}>
            <option>I write lyrics or shayari</option><option>I make music</option><option>Both</option>
          </select></label>
          <p className="ownership-note">You own what you post. Others need your permission to use it, and must credit you.</p>
          <button className="auth-submit" onClick={createProfile}>Agree and create profile <span aria-hidden="true">→</span></button>
        </section>
      ) : (
        <>
          {tab === "requests" ? <Requests userId={userId} /> : <Feed userId={userId} view={tab} role={profile.role} />}
        </>
      )}

      {userId && !profile && msg && <p className="page-message" role="alert">{msg}</p>}
    </main>
  );
}

export default function Home() {
  return <Suspense><HomeView /></Suspense>;
}
