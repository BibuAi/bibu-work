import type { SFSymbol } from 'expo-symbols';

import type { PermissionMode, ThreadDTO, ToolCallPart } from './types';

export const PERMISSION_MODES: { id: PermissionMode; label: string; icon: SFSymbol; hint: string }[] = [
  { id: 'text', label: 'Text', icon: 'doc.text', hint: 'Web lesen und Dateien im Projekt' },
  { id: 'browser', label: 'Browser', icon: 'globe', hint: 'Zusätzlich Browser und Verbindungen' },
  { id: 'full', label: 'Voll', icon: 'terminal', hint: 'Zusätzlich Shell in der Box und Plugins' },
  { id: 'screen', label: 'Bildschirm', icon: 'desktopcomputer', hint: 'Maus und Tastatur auf einem Desktop' },
];

export function permissionMode(id: PermissionMode) {
  return PERMISSION_MODES.find((m) => m.id === id) ?? PERMISSION_MODES[0];
}

const TOOL_LABEL: Record<string, [string, string, SFSymbol]> = {
  shell: ['Führt Befehl aus', 'Befehl ausgeführt', 'terminal'],
  read_file: ['Liest Datei', 'Datei gelesen', 'doc.text'],
  write_file: ['Schreibt Datei', 'Datei geschrieben', 'square.and.pencil'],
  list_files: ['Sieht Dateien an', 'Dateien angesehen', 'folder'],
  share_file: ['Teilt Datei', 'Datei geteilt', 'square.and.arrow.up'],
  web_fetch: ['Firecrawl liest Webseite', 'Webseite gelesen', 'flame'],
  web_search: ['Firecrawl sucht im Web', 'Im Web gesucht', 'magnifyingglass'],
  browser: ['Nutzt Browser', 'Browser genutzt', 'safari'],
  screen: ['Bedient den Bildschirm', 'Bildschirm bedient', 'desktopcomputer'],
  send_email: ['Bereitet Mail vor', 'Mail vorbereitet', 'envelope'],
  request_mode: ['Fragt nach mehr Rechten', 'Mehr Rechte angefragt', 'lock.shield'],
  use_skill: ['Lädt Skill', 'Skill geladen', 'wand.and.stars'],
  read_skill_file: ['Liest Skill Datei', 'Skill Datei gelesen', 'book'],
  render_html: ['Baut Ansicht', 'Ansicht erstellt', 'rectangle.on.rectangle'],
  export_docx: ['Erstellt Word Dokument', 'Word Dokument erstellt', 'doc.richtext'],
  remember: ['Merkt sich etwas', 'Gemerkt', 'brain'],
  schedule_wakeup: ['Plant Wake up', 'Wake up geplant', 'alarm'],
  list_bots: ['Schaut nach den Bots', 'Bots angesehen', 'person.3'],
  message_bot: ['Schreibt einem Bot', 'Bot beauftragt', 'paperplane'],
  update_bot: ['Ändert sein Profil', 'Profil geändert', 'person.crop.circle.badge.checkmark'],
  create_thread: ['Legt Thread an', 'Thread angelegt', 'number'],
};

function prettyTool(name: string): string {
  return name
    .replace(/^mcp__|^plugin__/, '')
    .split('__')
    .map((s) => s.replace(/[_-]+/g, ' ').trim())
    .filter(Boolean)
    .join(' · ');
}

export function toolLabel(c: ToolCallPart): string {
  const l = TOOL_LABEL[c.toolName];
  if (l) return c.status === 'running' ? l[0] : l[1];
  const pretty = prettyTool(c.toolName);
  return c.status === 'running' ? `Nutzt ${pretty}` : pretty.charAt(0).toUpperCase() + pretty.slice(1);
}

export function toolIcon(c: ToolCallPart): SFSymbol {
  if (c.toolName.startsWith('mcp__')) return 'puzzlepiece.extension';
  if (c.toolName.startsWith('plugin__')) return 'shippingbox';
  return TOOL_LABEL[c.toolName]?.[2] ?? 'hammer';
}

export function toolMeta(c: ToolCallPart): string {
  const i = (c.input ?? {}) as Record<string, unknown>;
  const v =
    i.command ??
    i.url ??
    i.query ??
    i.path ??
    i.filename ??
    i.title ??
    i.name ??
    (i.action ? `${String(i.action)} ${String(i.url ?? i.selector ?? i.text ?? '')}` : '');
  return String(v).split('\n')[0]?.slice(0, 120) ?? '';
}

export function fmtDuration(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function relTime(iso: string): string {
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'jetzt';
  if (diff < 3600) return `${Math.floor(diff / 60)} min`;
  const today = new Date();
  if (d.toDateString() === today.toDateString())
    return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Gestern';
  if (diff < 6 * 86400) return d.toLocaleDateString('de-DE', { weekday: 'long' });
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function usd(n: number): string {
  return `${n.toFixed(n < 1 ? 3 : 2).replace('.', ',')} $`;
}

export const STATUS: Record<ThreadDTO['status'], { label: string; icon: SFSymbol; color: string } | null> = {
  idle: null,
  running: { label: 'Arbeitet', icon: 'circle.dotted', color: '#0A84FF' },
  paused: { label: 'Pausiert', icon: 'pause.circle.fill', color: '#FF9F0A' },
  waiting: { label: 'Wartet auf Freigabe', icon: 'hand.raised.fill', color: '#FF9F0A' },
  error: { label: 'Fehler', icon: 'exclamationmark.triangle.fill', color: '#FF453A' },
};
