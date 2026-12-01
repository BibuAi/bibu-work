"use client";

import { Coins } from "./Coins";

// Split screen for login and registration: BibuWork coins in front of a white wall on the left,
// the form on the right. On narrow screens only the form is shown.
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-art">
        <Coins className="auth-coins" />
        <div className="auth-brand">
          <svg viewBox="0 0 100 100" width="30" height="30" aria-hidden="true">
            <circle cx="50" cy="50" r="46" fill="#17131F" />
            <rect x="56.1" y="28.5" width="12.9" height="12.9" rx="3.4" fill="#FFFFFF" transform="rotate(-8 62.6 35)" />
            <rect x="74.5" y="26.7" width="12.9" height="12.9" rx="3.4" fill="#FFFFFF" transform="rotate(-8 81 33.1)" />
          </svg>
          <span className="wordmark"><b>Bibu</b><i>Work</i></span>
        </div>
        <figure className="auth-quote">
          <blockquote>„Dein Agent, auf deinem Server, mit deinen Daten.“</blockquote>
          <figcaption>Selbst gehostet · Open Source</figcaption>
        </figure>
      </aside>
      <main className="auth-main">
        <div className="auth-panel">{children}</div>
        <footer className="auth-foot">
          <a href="https://github.com/BibuAi/bibu-work" target="_blank" rel="noreferrer">GitHub</a>
        </footer>
      </main>
    </div>
  );
}
