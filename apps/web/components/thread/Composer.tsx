"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { BotDTO, JobDTO, ProjectDTO } from "@/lib/types";
import { BotAvatar } from "../BotAvatar";
import { Icon } from "../Icon";
import { Menu, type MenuItem } from "../ui";

export type PendingAttachment = { key: string; name: string; file?: File; fileId?: string; path?: string; uploading?: boolean };

export function Composer(props: {
  disabled: boolean;
  disabledReason?: string | null;
  attachments: PendingAttachment[];
  onAddFiles: (files: File[]) => void;
  onRemoveAttachment: (key: string) => void;
  modelLabel: string;
  permission: ReactNode;
  modelItems: MenuItem[];
  project: ProjectDTO | null;
  projects: ProjectDTO[] | null;
  onProject?: (id: string | null) => void;
  onProjectClick?: () => void;
  projectFileItems: MenuItem[];
  filesMenuItems: MenuItem[];
  job: JobDTO | null;
  onSend: (text: string) => Promise<boolean>;
  onControl: (a: "pause" | "resume" | "cancel") => void;
  placeholder?: string;
  /** Bots of a group chat, offered after typing @. */
  mentionBots?: BotDTO[];
}) {
  const [text, setText] = useState("");
  const [mention, setMention] = useState<{ start: number; query: string; index: number } | null>(null);
  const matches = mention && props.mentionBots ? props.mentionBots.filter((b) => b.name.toLowerCase().startsWith(mention.query.toLowerCase())).slice(0, 6) : [];

  const findMention = (value: string, caret: number) => {
    if (!props.mentionBots?.length) return setMention(null);
    const before = value.slice(0, caret);
    const m = /(^|\s)@([\p{L}\p{N}_-]*)$/u.exec(before);
    setMention(m ? { start: caret - (m[2]?.length ?? 0) - 1, query: m[2] ?? "", index: 0 } : null);
  };
  const pickMention = (b: BotDTO) => {
    if (!mention) return;
    const el = ta.current;
    const caret = el?.selectionStart ?? text.length;
    const next = `${text.slice(0, mention.start)}@${b.name} ${text.slice(caret)}`;
    setText(next);
    setMention(null);
    const pos = mention.start + b.name.length + 2;
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(pos, pos);
    });
  };
  const [sending, setSending] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const running = props.job?.status === "running" || props.job?.status === "queued";
  const paused = props.job?.status === "paused";
  const waiting = props.job?.status === "waiting";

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
      {matches.length > 0 && mention && (
        <div className="mention-pop" role="listbox" aria-label="Bot erwähnen">
          {matches.map((b, i) => (
            <button
              key={b.id}
              type="button"
              role="option"
              aria-selected={i === mention.index}
              className={i === mention.index ? "on" : ""}
              onMouseDown={(e) => {
                e.preventDefault();
                pickMention(b);
              }}>
              <BotAvatar bot={b} size={20} />
              <span className="mention-n">{b.name}</span>
              {b.label && <span className="mention-s">{b.label}</span>}
            </button>
          ))}
        </div>
      )}
      <textarea
        ref={ta}
        rows={1}
        value={text}
        placeholder={props.disabledReason ?? props.placeholder ?? (running ? "Nachricht an den laufenden Job, wird am nächsten Prüfpunkt gelesen" : "Was soll BibuWork erledigen?")}
        aria-label="Nachricht"
        disabled={props.disabled}
        onChange={(e) => {
          setText(e.target.value);
          findMention(e.target.value, e.target.selectionStart ?? e.target.value.length);
        }}
        onBlur={() => setMention(null)}
        onKeyDown={(e) => {
          if (matches.length && mention) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const d = e.key === "ArrowDown" ? 1 : -1;
              setMention({ ...mention, index: (mention.index + d + matches.length) % matches.length });
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              const b = matches[mention.index];
              if (b) pickMention(b);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setMention(null);
              return;
            }
          }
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
        <Menu
          dir="up"
          items={[
            { label: "Vom Gerät hochladen", icon: "clip", sub: "Oder Dateien ins Fenster ziehen", onClick: () => fileInput.current?.click() },
            ...(props.projectFileItems.length ? [{ sep: true as const }, ...props.projectFileItems] : []),
          ]}
          trigger={({ onClick, open }) => (
            <button className="icon-btn sm" onClick={onClick} aria-haspopup="menu" aria-expanded={open} aria-label="Datei anhängen" title="Datei anhängen"><Icon name="clip" /></button>
          )}
        />
        {props.projects && props.onProject ? (
          <Menu
            dir="up"
            items={[
              { heading: "Bot" },
              ...props.projects.filter((p) => !p.hidden || p.id === props.project?.id).map((p) => ({ label: p.name, sub: p.label || undefined, checked: props.project?.id === p.id, onClick: () => props.onProject?.(p.id) })),
            ]}
            trigger={({ onClick }) => (
              <button className="proj-chip bot-chip" onClick={onClick} title="Bot wählen"><BotAvatar bot={props.project} size={16} /><span>{props.project?.name ?? "Bot"}</span></button>
            )}
          />
        ) : (
          <Menu
            dir="up"
            items={props.filesMenuItems}
            trigger={({ onClick, open }) => (
              <button className="proj-chip" onClick={onClick} aria-haspopup="menu" aria-expanded={open} title="Dateien"><Icon name="folder" /><span>{props.project?.name ?? "Dateien"}</span></button>
            )}
          />
        )}
        {props.permission}
        <span className="spacer" />
        <Menu
          dir="up"
          align="right"
          items={props.modelItems}
          trigger={({ onClick, open }) => (
            <button className="model-btn" onClick={onClick} aria-haspopup="menu" aria-expanded={open} title="Modell wählen">
              <span>{props.modelLabel}</span>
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
        {(running || paused || waiting) && !text.trim() ? (
          <button className="send" data-mode="stop" onClick={() => props.onControl("cancel")} aria-label="Abbrechen" title="Job abbrechen"><Icon name="stop" /></button>
        ) : (
          <button className="send" disabled={!canSend} onClick={() => void send()} aria-label="Senden"><Icon name="up" /></button>
        )}
      </div>
    </div>
  );
}
