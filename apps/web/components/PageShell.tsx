"use client";

import type { ReactNode } from "react";
import { MainHead } from "./Shell";

export function PageShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="main">
      <MainHead>
        <span className="title">{title}</span>
      </MainHead>
      <div className="page">
        <div className="pg-in enter">{children}</div>
      </div>
    </main>
  );
}
