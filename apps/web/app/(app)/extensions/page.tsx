"use client";

import { useEffect, useRef, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { PageHead, Tabs } from "@/components/ui";
import { useApp } from "@/components/AppContext";
import { SkillsPanel } from "@/components/extensions/SkillsPanel";
import { McpPanel } from "@/components/extensions/McpPanel";
import { PluginsPanel } from "@/components/extensions/PluginsPanel";

type Tab = "skills" | "mcp" | "plug";

export default function ExtensionsPage() {
  const { toast } = useApp();
  const [tab, setTab] = useState<Tab>("skills");
  const [mcpView, setMcpView] = useState<"discover" | "installed">("discover");
  const [ready, setReady] = useState(false);
  const toastRef = useRef(toast);
  toastRef.current = toast;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get("tab");
    if (t === "mcp" || t === "skills" || t === "plug") setTab(t);
    const oauth = params.get("oauth");
    if (oauth) {
      setMcpView("installed");
      toastRef.current(oauth === "ok" ? `Angemeldet. ${params.get("msg") ?? ""}` : `Anmeldung fehlgeschlagen: ${params.get("msg") ?? ""}`);
      window.history.replaceState(null, "", "/extensions?tab=mcp");
    }
    setReady(true);
  }, []);

  return (
    <PageShell title="Erweiterungen">
      <PageHead title="Erweiterungen" sub="Skills bringen dem Agenten neue Fähigkeiten bei, MCP Server verbinden ihn mit deinen Apps, Plugins liefern eigene Werkzeuge für die Box." />
      <Tabs value={tab} options={[["skills", "Skills"], ["mcp", "MCP Server"], ["plug", "Plugins"]]} onChange={setTab} />
      {ready && (
        <div className="mk-tab" key={tab}>
          {tab === "skills" ? <SkillsPanel initialView="discover" /> : tab === "mcp" ? <McpPanel initialView={mcpView} /> : <PluginsPanel />}
        </div>
      )}
    </PageShell>
  );
}
