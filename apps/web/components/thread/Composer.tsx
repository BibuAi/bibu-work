"use client";

import { useEffect, useRef, useState } from "react";
import { permissionModeLabels } from "@bibu/shared";
import type { JobDTO, PermissionMode, ProjectDTO } from "@/lib/types";
import { Icon } from "../Icon";
import { Menu } from "../ui";

export type PendingAttachment = { key: string; name: string; file?: File; fileId?: string; uploading?: boolean };

export function Composer(props: {
  disabled: boolean;
  disabledReason?: string | null;
  attachments: PendingAttachment[];
  onAddFiles: (files: File[]) => void;
  onRemoveAttachment: (key: string) => void;
  mode: PermissionMode;
  onMode: (m: PermissionMode) => void;
  project: ProjectDTO | null;
  projects: ProjectDTO[] | null;
  onProject?: (id: string | null) => void;
  onProjectClick?: () => void;
  job: JobDTO | null;
  onSend: (text: string) => Promise<boolean>;
  onControl: (a: "pause" | "resume" | "cancel") => void;
  placeholder?: string;
}) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const running = props.job?.status === "running" || props.job?.status === "queued";
  const paused = props.job?.status === "paused";

  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  async function send() {
    if (sending || props.disabled) return;
    if (!text.trim() && !props.attachments.some((a) => a.fileId)) return;
    if (props.attachments.some((a) => a.uploading)) return;
    setSending(true);
    const ok = await props.onSend(text);
    setSending(false);
    if (ok) setText("");
    ta.current?.focus();
  }

  const canSend = !props.disabled && !sending && (text.trim().length > 0 || props.attachments.length > 0);

  return (
    <div className="composer">
      <div className="attach-row">
        {props.attachments.map((a) => (
          <span className="att" key={a.key}>
            {a.uploading ? <span className="spin" /> : <Icon name="file" />}
            {a.name}
            <button onClick={() => props.onRemoveAttachment(a.key)} aria-label="Entfernen"><Icon name="x" /></button>
          </span>
        ))}
      </div>
      <textarea
        ref={ta}
        rows={1}
        value={text}
        placeholder={props.disabledReason ?? props.placeholder ?? (running ? "Nachricht an den laufenden Job, wird am nächsten Prüfpunkt gelesen" : "Was soll BibuWork erledigen?")}
        aria-label="Nachricht"
        disabled={props.disabled}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send();
          }
        }}
        onPaste={(e) => {
          const files = Array.from(e.clipboardData.files);
          if (files.length) {
            e.preventDefault();
            props.onAddFiles(files);
          }
        }}
      />
      <div className="composer-row">
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) props.onAddFiles(files);
          }}
        />
        <button className="icon-btn sm" onClick={() => fileInput.current?.click()} aria-label="Datei anhängen" title="Datei anhängen"><Icon name="clip" /></button>
        {props.projects && props.onProject ? (
          <Menu
            dir="up"
            items={[
              { heading: "Projekt" },
              ...props.projects.map((p) => ({ label: p.name, checked: props.project?.id === p.id, onClick: () => props.onProject?.(p.id) })),
              { label: "Kein Projekt", checked: !props.project, onClick: () => props.onProject?.(null) },
            ]}
            trigger={({ onClick }) => (
              <button className="proj-chip" onClick={onClick} title="Projekt wählen"><Icon name="folder" /><span>{props.project?.name ?? "Kein Projekt"}</span></button>
            )}
          />
        ) : (
          <button className="proj-chip" onClick={props.onProjectClick} title="Dateien"><Icon name="folder" /><span>{props.project?.name ?? "Dateien"}</span></button>
        )}
        <span className="spacer" />
        <Menu
          dir="up"
          align="right"
          items={[
            { heading: "Permission Mode" },
            ...(["text", "browser", "full"] as const).map((m) => ({ label: permissionModeLabels[m].label, sub: permissionModeLabels[m].description, checked: props.mode === m, onClick: () => props.onMode(m) })),
          ]}
          trigger={({ onClick, open }) => (
            <button className="model-btn" onClick={onClick} aria-haspopup="menu" aria-expanded={open} title="Permission Mode">
              <Icon name={props.mode === "full" ? "terminal" : props.mode === "browser" ? "globe" : "file"} />
              <span>{permissionModeLabels[props.mode].label}</span>
              <Icon name="chev" />
            </button>
          )}
        />
        {running && (
          <button className="send pause" onClick={() => props.onControl("pause")} aria-label="Pausieren" title="Am nächsten Prüfpunkt pausieren"><Icon name="pause" /></button>
        )}
        {paused && (
          <button className="send pause" onClick={() => props.onControl("resume")} aria-label="Fortsetzen" title="Fortsetzen"><Icon name="play" /></button>
        )}
        {(running || paused) && !text.trim() ? (
          <button className="send" data-mode="stop" onClick={() => props.onControl("cancel")} aria-label="Abbrechen" title="Job abbrechen"><Icon name="stop" /></button>
        ) : (
          <button className="send" disabled={!canSend} onClick={() => void send()} aria-label="Senden"><Icon name="up" /></button>
        )}
      </div>
    </div>
  );
}
