"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { get, post } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    get<{ needsSetup: boolean }>("/setup").then((r) => {
      if (r.needsSetup) router.replace("/register");
    }, () => undefined);
  }, [router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post("/auth/sign-in/email", { email, password });
      router.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Anmeldung fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div>
          <div className="wordmark"><b>Bibu</b><i>Work</i></div>
          <p className="login-sub">Melde dich an, um loszulegen.</p>
        </div>
        <form className="login-box auth-form" onSubmit={submit}>
          <label className="field"><span className="field-l">E-Mail</span><input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
          <label className="field"><span className="field-l">Passwort</span><input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
          {error && <div className="errline">{error}</div>}
          <button className="btn solid" disabled={busy}>{busy ? "Anmelden…" : "Anmelden"}</button>
        </form>
        <p className="hint" style={{ textAlign: "left" }}>Neue Konten gibt es nur per Einladungslink vom Admin.</p>
      </div>
    </div>
  );
}
