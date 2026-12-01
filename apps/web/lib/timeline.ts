import type { MessageDTO, MessagePart, NoticePart, ToolCallPart } from "@bibu/shared";

export function fmtDuration(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function plain(text: string): string {
  return text.replace(/[*_`#>]+/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim();
}

function splitSentence(text: string): { title: string; rest: string } {
  const flat = plain(text);
  const m = /^(.{8,}?[.!?:])(\s+|$)/.exec(flat);
  const head = m?.[1] ?? flat;
  if (head.length > 90) return { title: `${flat.slice(0, 88).trimEnd()} …`, rest: text.trim() };
  return { title: head, rest: flat.slice(head.length).trim() };
}

export type Thought = { title: string; body: string };

export function thoughtSections(text: string): Thought[] {
  const out: Thought[] = [];
  let title: string | null = null;
  let lines: string[] = [];
  const flush = () => {
    const body = lines.join("\n").trim();
    if (title) out.push({ title, body });
    else if (body) {
      const { title: t, rest } = splitSentence(body);
      out.push({ title: t, body: rest });
    }
  };
  for (const line of text.split("\n")) {
    const h = /^\s*\*\*(.+?)\*\*\s*$/.exec(line) ?? /^\s*#{1,4}\s+(.+?)\s*$/.exec(line);
    if (h?.[1]) {
      flush();
      title = plain(h[1]);
      lines = [];
    } else lines.push(line);
  }
  flush();
  return out;
}

export type WorkItem = { kind: "thought"; key: string; t: Thought } | { kind: "step"; key: string; c: ToolCallPart } | { kind: "note"; key: string; part: NoticePart };
export type BodyItem = { kind: "text"; key: string; text: string; messageId: string } | { kind: "html"; key: string; part: Extract<MessagePart, { type: "html" }> };
export type Seg = { kind: "seg"; key: string; work: WorkItem[]; body: BodyItem[]; fileIds: string[]; start: string; end: string | null };
export type SteerPiece = { kind: "steer"; key: string; m: MessageDTO; reply: MessageDTO | null; read: boolean };
export type Piece = Seg | SteerPiece | { kind: "notice"; key: string; part: NoticePart } | { kind: "reply"; key: string; m: MessageDTO };

const INLINE_NOTES = new Set<NoticePart["kind"]>(["paused", "resumed", "checkpoint"]);

/** allText: show every text as a bubble (the work of a subagent, where nothing is sent). */
export function buildPieces(ms: MessageDTO[], allText = false): Piece[] {
  const pieces: Piece[] = [];
  let seg: Seg | null = null;
  const close = (at: string) => {
    if (seg) seg.end = at;
    seg = null;
  };
  const markRead = () => {
    for (const p of pieces) if (p.kind === "steer") p.read = true;
  };
  for (const m of ms) {
    if (m.role === "user") {
      close(m.createdAt);
      pieces.push({ kind: "steer", key: m.id, m, reply: null, read: false });
      continue;
    }
    if (m.kind === "reception") {
      const target = [...pieces].reverse().find((p): p is SteerPiece => p.kind === "steer" && p.reply === null);
      if (target) target.reply = m;
      else pieces.push({ kind: "reply", key: m.id, m });
      continue;
    }
    if (m.kind === "notice") {
      const p = m.parts[0];
      if (!p || p.type !== "notice") continue;
      if (p.kind === "steering") {
        markRead();
        continue;
      }
      const open: Seg | null = seg;
      if (INLINE_NOTES.has(p.kind) && open) open.work.push({ kind: "note", key: m.id, part: p });
      else {
        close(m.createdAt);
        pieces.push({ kind: "notice", key: m.id, part: p });
      }
      continue;
    }
    markRead();
    let s: Seg | null = seg;
    if (!s) {
      s = { kind: "seg", key: `s-${m.id}`, work: [], body: [], fileIds: [], start: m.createdAt, end: null };
      pieces.push(s);
      seg = s;
    }
    let ri = 0;
    let ti = 0;
    for (const p of m.parts) {
      if (p.type === "reasoning") {
        const r = ri++;
        thoughtSections(p.text).forEach((t, i) => s.work.push({ kind: "thought", key: `${m.id}-r${r}-${i}`, t }));
      } else if (p.type === "tool-call" && p.toolName === "send_message") {
        // The message itself shows as a bubble (kind "say"), not as a work step.
        continue;
      } else if (p.type === "tool-call") {
        s.work.push({ kind: "step", key: p.toolCallId, c: p });
        for (const id of p.fileIds ?? []) if (!s.fileIds.includes(id)) s.fileIds.push(id);
      } else if (p.type === "text") {
        const key = `${m.id}-t${ti++}`;
        // Only what a Bot sent with send_message (kind "say") is a chat bubble; any other text is
        // its internal notes and goes into the work log.
        if (p.text && (m.kind === "say" || allText)) s.body.push({ kind: "text", key, text: p.text, messageId: m.id });
        else if (p.text.trim()) thoughtSections(p.text).forEach((t, i) => s.work.push({ kind: "thought", key: `${key}-${i}`, t }));
      } else if (p.type === "html") s.body.push({ kind: "html", key: `h-${p.id}`, part: p });
    }
  }
  return pieces;
}

export type Group = { type: "user"; m: MessageDTO } | { type: "notice"; m: MessageDTO } | { type: "job"; jobId: string | null; ms: MessageDTO[] };

export function groupMessages(list: MessageDTO[]): Group[] {
  const out: Group[] = [];
  for (const m of list) {
    const joins = m.role === "assistant" || (m.kind === "steering" && m.jobId !== null);
    if (!joins) out.push({ type: "user", m });
    else if (m.kind === "notice" && m.jobId === null) out.push({ type: "notice", m });
    else {
      const last = out[out.length - 1];
      if (last?.type === "job" && last.jobId === m.jobId) last.ms.push(m);
      else out.push({ type: "job", jobId: m.jobId, ms: [m] });
    }
  }
  return out;
}
