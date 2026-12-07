import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowRightLeft, Check, CircleAlert, KeyRound } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { appRootUrl, completePasswordReset, readResetToken, requestPasswordReset, signInWithGoogle } from "../../lib/authFlows";
import { PASSWORD_MIN_LENGTH } from "../../lib/passwordPolicy";

export function AuthFrame({ eyebrow, title, subtitle, children }: { eyebrow: string; title: string; subtitle: string; children: ReactNode }) {
  return <div className="auth-layout"><div className="auth-art"><div className="art-orb orb-one" /><div className="art-orb orb-two" /><span className="eyebrow">THE CARD POOL, IN SYNC</span><h1>Every card has<br /><em>a place.</em></h1><p>Know what you own, where it is, and which deck needs it — together.</p><div className="auth-art-bottom"><span>SHARED COLLECTION MANAGEMENT</span><span>01 / 01</span></div></div>
    <div className="auth-form-wrap"><div className="auth-card"><Link to="/" className="brand"><span className="brand-mark">R</span><span>RIFTBOUND<span className="brand-sub">SHARED POOL</span></span></Link><span className="eyebrow auth-eyebrow">{eyebrow}</span><h2>{title}</h2><p className="muted">{subtitle}</p>{children}</div></div></div>;
}

export function Notice({ error, notice }: { error?: string; notice?: string }) {
  return <>{error && <div className="alert error" role="alert"><CircleAlert size={17} />{error}</div>}{notice && <div className="alert success" role="status"><Check size={17} />{notice}</div>}</>;
}

function GoogleMark() {
  return <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" /><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" /><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" /><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" /></svg>;
}

export function GoogleButton({ label, onError }: { label: string; onError: (message: string) => void }) {
  const [loading, setLoading] = useState(false);
  return <button type="button" className="button secondary full google-button" disabled={loading} onClick={async () => {
    if (!supabase) return;
    setLoading(true);
    const result = await signInWithGoogle(supabase.auth, appRootUrl(window.location));
    if (!result.ok) { onError(result.error); setLoading(false); }
  }}><GoogleMark />{loading ? "Redirecting…" : label}</button>;
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase || cooldown > 0) return;
    setError(""); setNotice(""); setLoading(true);
    const result = await requestPasswordReset(supabase.auth, email, appRootUrl(window.location));
    setLoading(false);
    if (result.ok) { setNotice(result.message); setCooldown(60); } else setError(result.error);
  };
  return <AuthFrame eyebrow="ACCOUNT RECOVERY" title="Forgot your password?" subtitle="Enter the email you use for the pool. Accounts created with Google can use this to set a password too.">
    <Notice error={error} notice={notice} />
    <form onSubmit={(e) => void submit(e)}>
      <label>Email<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
      <button className="button primary full" disabled={loading || cooldown > 0}>{loading ? "Please wait…" : cooldown > 0 ? `Send again in ${cooldown}s` : "Send reset link"}<KeyRound size={16} /></button>
    </form>
    <div className="auth-switch">Remembered it?<Link to="/">Back to sign in</Link></div>
  </AuthFrame>;
}

export function ResetPasswordPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const token = readResetToken(location.search);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  // True when Supabase already established a recovery session (PKCE redirect or
  // a previous attempt that verified the token but failed to save the password).
  const [hasRecoverySession, setHasRecoverySession] = useState(false);
  useEffect(() => {
    if (!supabase || token) return;
    void supabase.auth.getSession().then(({ data }) => setHasRecoverySession(Boolean(data.session)));
  }, [token]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    setError(""); setNotice(""); setLoading(true);
    const result = await completePasswordReset(supabase.auth, { token, password, confirmation, hasRecoverySession });
    setLoading(false);
    if (result.ok) {
      setNotice(`${result.message} Redirecting…`);
      window.setTimeout(() => navigate("/", { replace: true }), 1500);
    } else {
      setError(result.error);
      if (result.sessionEstablished) setHasRecoverySession(true);
    }
  };
  const missing = !token && !hasRecoverySession;
  return <AuthFrame eyebrow="ACCOUNT RECOVERY" title="Choose a new password" subtitle={`Use at least ${PASSWORD_MIN_LENGTH} characters. The link in your email works only once.`}>
    <Notice error={error || (missing ? "Open this page from the link in the reset email." : "")} notice={notice} />
    <form onSubmit={(e) => void submit(e)}>
      <label>New password<input required type="password" minLength={PASSWORD_MIN_LENGTH} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></label>
      <label>Confirm new password<input required type="password" minLength={PASSWORD_MIN_LENGTH} value={confirmation} onChange={(e) => setConfirmation(e.target.value)} autoComplete="new-password" /></label>
      <button className="button primary full" disabled={loading || missing}>{loading ? "Please wait…" : "Update password"}<ArrowRightLeft size={16} /></button>
    </form>
    <div className="auth-switch">Link expired?<Link to="/forgot-password">Request a new one</Link></div>
  </AuthFrame>;
}
