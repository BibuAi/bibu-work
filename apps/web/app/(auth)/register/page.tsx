"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { Bot, type BotMood } from "@/components/auth/Bot";
import { Icon } from "@/components/Icon";
import { get, post } from "@/lib/api";
import { caretPoint } from "@/lib/caret";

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
  const [done, setDone] = useState(false);
  const [focus, setFocus] = useState<"name" | "email" | "password" | null>(null);
  const refs = { name: useRef<HTMLInputElement>(null), email: useRef<HTMLInputElement>(null) };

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
      setDone(true);
      setTimeout(() => router.replace("/"), 750);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registrierung fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  }

  const blocked = setup === false && (!invite || inviteState?.valid === false);

  const mood: BotMood = done ? "success" : error ? "error" : busy ? "busy" : focus === "password" ? "password" : focus ? "email" : "idle";
  const lookAt = () => (focus && focus !== "password" ? caretPoint(refs[focus].current!) : null);

  return (
    <AuthShell>
      <Bot className="auth-bot" mood={mood} lookAt={lookAt} size={104} />
      <h1 className="auth-title">{setup ? "Willkommen bei BibuWork" : "Konto anlegen"}</h1>
      <p className="auth-sub">{setup ? "Richte den ersten Zugang ein. Dieses Konto wird Admin." : "Schön, dass du da bist."}</p>
      {blocked ? (
        <div className="auth-form">
          <div className="auth-error" role="alert">
            <Icon name="circleAlert" />
            <span>{invite ? "Dieser Einladungslink ist ungültig oder abgelaufen." : "Für ein neues Konto brauchst du einen Einladungslink vom Admin."}</span>
          </div>
          <button className="auth-btn secondary" onClick={() => router.push("/login")}>Zur Anmeldung</button>
        </div>
      ) : (
        <form className="auth-form" onSubmit={submit}>
          <label className="auth-field">
            <span className="auth-label">Name</span>
            <input ref={refs.name} className="auth-input" value={name} onChange={(e) => setName(e.target.value)} onFocus={() => setFocus("name")} onBlur={() => setFocus(null)} required autoComplete="name" placeholder="Wie heißt du?" />
          </label>
          <label className="auth-field">
            <span className="auth-label">E-Mail</span>
            <input ref={refs.email} className="auth-input" type="email" value={email} readOnly={Boolean(inviteState?.email)} onChange={(e) => setEmail(e.target.value)} onFocus={() => setFocus("email")} onBlur={() => setFocus(null)} required autoComplete="email" placeholder="du@beispiel.de" />
          </label>
          <label className="auth-field">
            <span className="auth-label">Passwort</span>
            <input className="auth-input" type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} onFocus={() => setFocus("password")} onBlur={() => setFocus(null)} required autoComplete="new-password" placeholder="Mindestens 8 Zeichen" />
          </label>
          {error && (
            <div className="auth-error" role="alert">
              <Icon name="circleAlert" />
              <span>{error}</span>
            </div>
          )}
          <button className={`auth-btn primary${done ? " done" : ""}`} disabled={busy || done || setup === null}>
            {done ? <><Icon name="check" /> Konto angelegt</> : busy ? <span className="spin" aria-label="Lege an…" /> : "Konto anlegen"}
          </button>
        </form>
      )}
      <p className="auth-hint">Schon ein Konto? <a href="/login">Anmelden</a></p>
    </AuthShell>
  );
}

export default function RegisterPage() {
  return (
    <Suspense>
      <RegisterForm />
    </Suspense>
  );
}
