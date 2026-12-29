"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";
import AuthAmbient from "../../AuthAmbient";
import { supabase } from "../../../lib/supabase";

export default function ResetPasswordPage() {
  const [ready, setReady] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      setHasSession(Boolean(data.session));
      setMessage(error?.message ?? (!data.session ? "This reset link is invalid or has expired. Request a new one and try again." : ""));
      setReady(true);
    });
    return () => { active = false; };
  }, []);

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password !== confirm) return setMessage("Those passwords don’t match.");
    setBusy(true);
    setMessage("");
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) setMessage(error.message);
    else setDone(true);
  }

  return (
    <main className="auth-page">
      <AuthAmbient />
      <section className="auth-panel" aria-labelledby="reset-title">
        <div className="auth-card">
          <header className="auth-card-header">
            <Link href="/" className="auth-brand"><span className="auth-mark"><img src="/halfsong-logo.png" alt="" /></span><span>Half Song</span></Link>
            <div className="auth-intro"><p className="auth-eyebrow">The collaboration studio</p><h1 id="reset-title">{done ? "Password updated" : "Choose a new password"}</h1><p className="auth-subtitle">{done ? "Your account is ready for the studio again." : "Set a new password to get back to your account."}</p></div>
          </header>
          {!ready ? <p className="auth-message" role="status">Checking your reset link…</p> : done ? <Link className="auth-submit auth-submit-link" href="/">Continue to Half Song <span aria-hidden="true">→</span></Link> : hasSession ? (
            <form className="auth-form" onSubmit={updatePassword}>
              <label className="auth-field"><span>New password</span><div className="auth-password-wrap"><input autoComplete="new-password" type={showPassword ? "text" : "password"} placeholder="At least 6 characters" minLength={6} value={password} onChange={event => setPassword(event.target.value)} required /><button type="button" className="auth-password-toggle" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(value => !value)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.2-6 9.5-6 9.5 6 9.5 6-3.2 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.6"/>{showPassword && <path d="m4 4 16 16"/>}</svg></button></div></label>
              <label className="auth-field"><span>Confirm new password</span><input autoComplete="new-password" type={showPassword ? "text" : "password"} placeholder="Enter it again" minLength={6} value={confirm} onChange={event => setConfirm(event.target.value)} required /></label>
              <button className="auth-submit" type="submit" disabled={busy}><span>{busy ? "Saving…" : "Update password"}</span><span aria-hidden="true">→</span></button>
              {message && <p className="auth-message" role="alert">{message}</p>}
            </form>
          ) : <><p className="auth-message" role="alert">{message}</p><Link className="auth-submit auth-submit-link" href="/">Request another reset link <span aria-hidden="true">→</span></Link></>}
          <footer className="auth-footer"><span>Need a different account?</span><Link href="/">Back to log in</Link></footer>
        </div>
      </section>
    </main>
  );
}
