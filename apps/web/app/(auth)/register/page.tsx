"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { get, post } from "@/lib/api";

function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const invite = params.get("invite");
  const [setup, setSetup] = useState<boolean | null>(null);
  const [inviteState, setInviteState] = useState<{ valid: boolean; email: string | null } | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    get<{ needsSetup: boolean }>("/setup").then((r) => setSetup(r.needsSetup), () => setSetup(false));
    if (invite)
      get<{ valid: boolean; email: string | null }>(`/invite/${encodeURIComponent(invite)}`).then((r) => {
        setInviteState(r);
        if (r.email) setEmail(r.email);
      }, () => setInviteState({ valid: false, email: null }));
  }, [invite]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post("/register", { name, email, password, inviteToken: invite ?? undefined });
      router.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registrierung fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  }

  const blocked = setup === false && (!invite || inviteState?.valid === false);

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div>
          <div className="wordmark"><b>Bibu</b><i>Work</i></div>
          <p className="login-sub">
            {setup ? "Richte den ersten Zugang ein. Dieses Konto wird Admin." : "Lege dein Konto an."}
          </p>
        </div>
        {blocked ? (
          <div className="login-box stack">
            <p className="dlg-sub">{invite ? "Dieser Einladungslink ist ungültig oder abgelaufen." : "Für ein neues Konto brauchst du einen Einladungslink vom Admin."}</p>
            <button className="btn ghost" onClick={() => router.push("/login")}>Zur Anmeldung</button>
          </div>
        ) : (
          <form className="login-box auth-form" onSubmit={submit}>
            <label className="field"><span className="field-l">Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" /></label>
            <label className="field"><span className="field-l">E-Mail</span><input className="input" type="email" value={email} readOnly={Boolean(inviteState?.email)} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
            <label className="field"><span className="field-l">Passwort</span><input className="input" type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" /></label>
            {error && <div className="errline">{error}</div>}
            <button className="btn solid" disabled={busy || setup === null}>{busy ? "Lege an…" : "Konto anlegen"}</button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterForm />
    </Suspense>
  );
}
