"use client";

import { BrandMark } from "../BrandMark";
import { Coins } from "./Coins";

// Split screen for login and registration: BibuWork coins in front of a white wall on the left,
// the form on the right. On narrow screens only the form is shown.
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-art">
        <Coins className="auth-coins" />
        <div className="auth-brand">
          <BrandMark size={30} />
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
