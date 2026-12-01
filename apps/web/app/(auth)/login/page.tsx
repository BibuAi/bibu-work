"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { Bot, type BotMood } from "@/components/auth/Bot";
import { Icon } from "@/components/Icon";
import { get, post } from "@/lib/api";
import { caretPoint } from "@/lib/caret";
import { PasskeyCancelled, passkeyAutofillSupported, passkeysSupported, signInWithPasskey } from "@/lib/passkey";

function greeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 11) return "Guten Morgen";
  if (h >= 11 && h < 17) return "Willkommen zurück";
  if (h >= 17 && h < 23) return "Guten Abend";
  return "Noch wach?";
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"password" | "passkey" | null>(null);
  const [done, setDone] = useState(false);
  const [focus, setFocus] = useState<"email" | "password" | null>(null);
  const [shake, setShake] = useState(0);
  const [hello, setHello] = useState("Anmelden");
  const [passkeys, setPasskeys] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Opened by the iPhone app (/login?app=1): after signing in, hand the app a one-time code
  // instead of entering the web app. The target is fixed, so nobody can redirect it elsewhere.
  const [forApp, setForApp] = useState(false);
  const appMode = useRef(false);
  const toApp = useCallback(async () => {
    const { code } = await post<{ code: string }>("/auth/app-login/code");
    location.href = `bibuwork://auth?code=${encodeURIComponent(code)}`;
  }, []);

  const finish = useCallback(() => {
    setDone(true);
    setError(null);
    if (appMode.current) {
      toApp().catch((err: unknown) => {
        setDone(false);
        setError(err instanceof Error ? err.message : "Verbinden mit der App fehlgeschlagen");
      });
      return;
    }
    setTimeout(() => router.replace("/"), 750);
  }, [router, toApp]);

  const fail = useCallback((msg: string) => {
    setError(msg);
    setShake((n) => n + 1);
  }, []);

  useEffect(() => {
    setHello(greeting());
    setPasskeys(passkeysSupported());
    if (new URLSearchParams(location.search).get("app") === "1") {
      appMode.current = true;
      setForApp(true);
      // Already signed in in this browser: go straight back to the app.
      get("/me").then(() => finish(), () => undefined);
    }
    get<{ needsSetup: boolean }>("/setup").then((r) => {
      if (r.needsSetup) router.replace("/register");
    }, () => undefined);
    // Offer saved passkeys right in the e-mail field's suggestions, where the browser can.
    let live = true;
    void passkeyAutofillSupported().then((ok) => {
      if (!ok || !live) return;
      // Errors stay silent here: this runs in the background, the button reports its own.
      signInWithPasskey(true).then(() => live && finish(), () => undefined);
    });
    return () => {
      live = false;
    };
  }, [router, finish]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || done) return;
    setBusy("password");
    setError(null);
    try {
      await post("/auth/sign-in/email", { email, password });
      finish();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Anmeldung fehlgeschlagen";
      fail(/invalid email or password/i.test(msg) ? "E-Mail oder Passwort stimmt nicht." : msg);
      passwordRef.current?.select();
    } finally {
      setBusy(null);
    }
  }

  async function passkey() {
    if (busy || done) return;
    setBusy("passkey");
    setError(null);
    try {
      await signInWithPasskey();
      finish();
    } catch (err) {
      if (!(err instanceof PasskeyCancelled)) fail(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  const [errorMood, setErrorMood] = useState(false);
  useEffect(() => {
    if (!shake) return;
    setErrorMood(true);
    // Restart the shake animation on every failed attempt.
    const form = formRef.current;
    if (form) {
      form.classList.remove("shake");
      void form.offsetWidth;
      form.classList.add("shake");
    }
    const t = setTimeout(() => setErrorMood(false), 1400);
    return () => clearTimeout(t);
  }, [shake]);

  const mood: BotMood = done
    ? "success"
    : errorMood
      ? "error"
      : busy
        ? "busy"
        : focus === "email"
          ? "email"
          : focus === "password"
            ? show
              ? "peek"
              : "password"
            : "idle";

  const lookAt = useCallback(() => {
    const el = focus === "password" ? passwordRef.current : emailRef.current;
    return el ? caretPoint(el) : null;
  }, [focus]);

  return (
    <AuthShell>
      <Bot className="auth-bot" mood={mood} lookAt={lookAt} size={104} />
      <h1 className="auth-title">{hello}</h1>
      <p className="auth-sub">{forApp ? (done ? "Zurück zur App …" : "Melde dich an, um die BibuWork App zu verbinden.") : "Melde dich bei deinem BibuWork an."}</p>

      <form ref={formRef} className="auth-form" onSubmit={submit}>
        <label className="auth-field">
          <span className="auth-label">E-Mail</span>
          <input
            ref={emailRef}
            className="auth-input"
            type="email"
            name="email"
            placeholder="du@beispiel.de"
            autoComplete="username webauthn"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onFocus={() => setFocus("email")}
            onBlur={() => setFocus(null)}
            required
          />
        </label>
        <label className="auth-field">
          <span className="auth-label">Passwort</span>
          <span className="auth-input-wrap">
            <input
              ref={passwordRef}
              className="auth-input has-eye"
              type={show ? "text" : "password"}
              name="password"
              placeholder="Dein Passwort"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onFocus={() => setFocus("password")}
              onBlur={() => setFocus(null)}
              required
            />
            <button
              type="button"
              className="auth-eye"
              aria-label={show ? "Passwort verbergen" : "Passwort anzeigen"}
              aria-pressed={show}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setShow((v) => !v);
                passwordRef.current?.focus();
              }}>
              <Icon name={show ? "eyeOff" : "eye"} />
            </button>
          </span>
        </label>

        {error && (
          <div className="auth-error" role="alert">
            <Icon name="circleAlert" />
            <span>{error}</span>
          </div>
        )}

        <button className={`auth-btn primary${done ? " done" : ""}`} disabled={busy !== null || done}>
          {done ? <><Icon name="check" /> Angemeldet</> : busy === "password" ? <span className="spin" aria-label="Anmelden…" /> : "Anmelden"}
        </button>

        {passkeys && !done && (
          <>
            <div className="auth-or">oder</div>
            <button type="button" className="auth-btn secondary" onClick={passkey} disabled={busy !== null}>
              {busy === "passkey" ? <span className="spin" aria-label="Warte auf Passkey…" /> : <><Icon name="fingerprint" /> Mit Passkey anmelden</>}
            </button>
          </>
        )}
      </form>

      <p className="auth-hint">Neue Konten gibt es nur per Einladungslink vom Admin.</p>
    </AuthShell>
  );
}
