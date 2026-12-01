import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useState, type ReactNode } from 'react';
import { DynamicColorIOS, Pressable, StyleSheet, Text, View, type ColorValue } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  Keyframe,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Markdown } from '@/components/markdown';
import { AnswerActions, copy, NativeMenu, useThreadActions } from '@/components/thread/actions';
import { SelectableMarkdown } from '@/components/thread/selectable-text';
import { authHeaders, fileUrl } from '@/lib/api';
import { openFile, openHtml } from '@/lib/files';
import { bytes, fmtDuration, toolIcon, toolLabel, toolMeta } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useData } from '@/lib/data';
import { useNav } from '@/lib/nav';
import { workOpenDefault } from '@/lib/appearance';
import { C, MONO } from '@/lib/theme';
import { buildPieces, plain, type Seg, type Thought, type WorkItem } from '@/lib/timeline';
import type { BotDTO, FileDTO, HtmlPart, JobDTO, MessageDTO, NoticePart, ToolCallPart } from '@/lib/types';
import { BotFace } from '@/components/bot-face';
import { BibuLogo } from '@/components/bibu-logo';

import { Glyph, ShimmerText, ToolGlyph } from './glyph';

// Mirrors the job block of apps/web/components/thread/Messages.tsx: one collapsible
// "Gearbeitet für …" head per segment, a list with a guide line, expandable steps and thoughts.

const EASE = 220;
const layout = LinearTransition.duration(EASE);

// `swap .18s`: the live label slides in from slightly below.
const swapIn = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 5 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }] },
}).duration(180);

// `grow .18s`: new steps fade in.
const grow = FadeIn.duration(180);

function Chevron({ open, size = 11, color = C.tertiary }: { open: boolean; size?: number; color?: ColorValue }) {
  const r = useSharedValue(open ? 0 : -90);
  useEffect(() => {
    r.value = withTiming(open ? 0 : -90, { duration: EASE });
  }, [open, r]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${r.value}deg` }] }));
  return (
    <Animated.View style={style}>
      <SymbolView name="chevron.down" size={size} tintColor={color} weight="semibold" />
    </Animated.View>
  );
}

function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  return open ? (
    <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)}>
      {children}
    </Animated.View>
  ) : null;
}

function inputValue(v: unknown): string {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 400 ? `${s.slice(0, 400)} …` : s;
}

function outputText(c: ToolCallPart): string {
  if (c.output === undefined || c.output === null || c.output === '') return '';
  const raw = typeof c.output === 'string' ? c.output : JSON.stringify(c.output, null, 2);
  return raw.length > 6000 ? `${raw.slice(0, 6000)}\n…` : raw;
}

export function StepRow({ c }: { c: ToolCallPart }) {
  const [open, setOpen] = useState(false);
  const failed = c.status === 'error' || c.isError === true;
  const input =
    c.input && typeof c.input === 'object' && !Array.isArray(c.input)
      ? Object.entries(c.input as Record<string, unknown>).filter(([, v]) => v !== undefined && v !== null && v !== '')
      : [];
  const out = open ? outputText(c) : '';
  const rows: [string, string, boolean][] = [
    ['Werkzeug', c.toolName, true],
    ...input.slice(0, 8).map(([k, v]) => [k, inputValue(v), true] as [string, string, boolean]),
    ...(c.summary ? [['Ergebnis', c.summary, false] as [string, string, boolean]] : []),
    ...(c.durationMs !== undefined ? [['Dauer', fmtDuration(c.durationMs), false] as [string, string, boolean]] : []),
  ];
  return (
    <Animated.View entering={grow} layout={layout}>
      <Pressable style={s.stepHead} onPress={() => {
          haptic.select();
          setOpen((v) => !v);
        }}>
        <ToolGlyph toolName={c.toolName} active={c.status === 'running'} color={failed ? C.red : C.tertiary} />
        <Text style={[s.stepLabel, failed && { color: C.red }]} numberOfLines={1}>
          {toolLabel(c)}
        </Text>
        <Text style={s.stepMeta} numberOfLines={1}>
          {toolMeta(c)}
        </Text>
        {c.status === 'waiting' ? (
          <SymbolView name="lock.shield" size={13} tintColor={C.orange} />
        ) : c.status === 'pending' ? (
          <SymbolView name="clock" size={13} tintColor={C.orange} />
        ) : failed ? (
          <SymbolView name="xmark" size={12} tintColor={C.red} weight="bold" />
        ) : null}
        <Chevron open={open} />
      </Pressable>
      <Collapse open={open}>
        <View style={s.detail}>
          {rows.map(([k, v, mono], i) => (
            <View key={`${k}-${i}`} style={s.detailRow}>
              <Text style={s.detailKey}>{k}</Text>
              <Text style={[s.detailVal, mono && s.mono]} selectable>
                {v}
              </Text>
            </View>
          ))}
        </View>
        {c.preview?.fileId && (
          <Image source={{ uri: fileUrl(c.preview.fileId), headers: authHeaders() }} style={s.shot} contentFit="cover" />
        )}
        {!!out && (
          <Text selectable style={s.out}>
            {out}
          </Text>
        )}
      </Collapse>
    </Animated.View>
  );
}

export function ThoughtRow({ t, live }: { t: Thought; live: boolean }) {
  const [open, setOpen] = useState(false);
  const expandable = t.body.length > 0;
  return (
    <Animated.View entering={grow} layout={layout}>
      <Pressable style={s.stepHead} disabled={!expandable} onPress={() => {
          haptic.select();
          setOpen((v) => !v);
        }}>
        <Glyph kind="idea" active={live} color={C.tertiary} />
        <Text style={[s.stepLabel, { flexShrink: 1, maxWidth: '60%' }]} numberOfLines={1}>
          {t.title}
        </Text>
        <Text style={[s.stepMeta, s.prose]} numberOfLines={1}>
          {open ? '' : plain(t.body)}
        </Text>
        {expandable && <Chevron open={open} />}
      </Pressable>
      <Collapse open={open}>
        <View style={s.thoughtBody}>
          <Markdown text={t.body} muted />
        </View>
      </Collapse>
    </Animated.View>
  );
}

const NOTE_ICON: Record<NoticePart['kind'], SFSymbol> = {
  checkpoint: 'flag',
  paused: 'pause',
  resumed: 'play',
  cancelled: 'stop',
  budget: 'exclamationmark.triangle',
  error: 'exclamationmark.triangle',
  steering: 'bubble.left',
  done: 'checkmark',
  wake: 'clock',
  trigger: 'clock',
  thread: 'number',
  botmsg: 'paperplane',
  takeover: 'globe',
};

type Live = { state: 'running' | 'paused' | 'waiting' } | null;

/** What the working Bot does right now, for the status above the chat bar. */
export function workStatus(ms: MessageDTO[], job: JobDTO): string {
  const segs = buildPieces(ms).filter((p): p is Seg => p.kind === 'seg');
  const last = segs[segs.length - 1];
  const work = last?.work ?? [];
  if (job.status === 'running' && last?.body.length && !work.some((w) => w.kind === 'step' && w.c.status === 'running')) return 'schreibt';
  return liveHead(work, { state: job.status === 'paused' ? 'paused' : job.status === 'waiting' ? 'waiting' : 'running' }).text;
}

function liveHead(work: WorkItem[], live: NonNullable<Live>): { text: string; glyph: ReactNode } {
  if (live.state === 'waiting')
    return { text: 'Wartet auf deine Freigabe', glyph: <SymbolView name="lock.shield" size={14} tintColor={C.orange} /> };
  if (live.state === 'paused') return { text: 'Pausiert', glyph: <SymbolView name="pause.fill" size={12} tintColor={C.tertiary} /> };
  const running = [...work]
    .reverse()
    .find((w): w is Extract<WorkItem, { kind: 'step' }> => w.kind === 'step' && w.c.status === 'running');
  if (running) {
    const meta = toolMeta(running.c);
    return {
      text: `${toolLabel(running.c)}${meta ? ` · ${meta}` : ''}`,
      glyph: <ToolGlyph key={running.c.toolName} toolName={running.c.toolName} active color={C.tertiary} />,
    };
  }
  const last = work[work.length - 1];
  if (last?.kind === 'thought') return { text: last.t.title, glyph: <Glyph key="idea" kind="idea" active color={C.tertiary} /> };
  return { text: 'Denkt nach', glyph: <Glyph key="think" kind="think" active color={C.tertiary} /> };
}

function WorkBlock({ seg, live, doneLabel }: { seg: Seg; live: Live; doneLabel: string }) {
  const [open, setOpen] = useState(workOpenDefault);
  // While the Bot works its status sits above the chat bar; afterwards the work is one line.
  if (live || !seg.work.some((w) => w.kind === 'step')) return null;
  const icons = [...new Set(seg.work.filter((w): w is Extract<WorkItem, { kind: 'step' }> => w.kind === 'step').map((w) => toolIcon(w.c)))].slice(0, 3);
  return (
    <Animated.View layout={layout}>
      <Pressable
        style={s.workPill}
        disabled={seg.work.length === 0}
        onPress={() => {
          haptic.select();
          setOpen((v) => !v);
        }}>
        <View style={s.workIcons}>
          {icons.length ? (
            icons.map((icon, i) => (
              <View key={icon} style={[s.workIcon, i > 0 && { marginLeft: -6 }]}>
                <SymbolView name={icon} size={10} tintColor={C.secondary} weight="semibold" />
              </View>
            ))
          ) : (
            <View style={s.workIcon}>
              <SymbolView name="sparkles" size={10} tintColor={C.secondary} weight="semibold" />
            </View>
          )}
        </View>
        <Text style={s.workLabel} numberOfLines={1}>
          {doneLabel}
        </Text>
        {seg.work.length > 0 && <Chevron open={open} size={11} />}
      </Pressable>
      <Collapse open={open}>
        <View style={s.workList}>
          {seg.work.map((w) =>
            w.kind === 'thought' ? (
              <ThoughtRow key={w.key} t={w.t} live={false} />
            ) : w.kind === 'step' ? (
              <StepRow key={w.key} c={w.c} />
            ) : (
              <View key={w.key} style={s.note}>
                <SymbolView name={NOTE_ICON[w.part.kind] ?? 'checkmark'} size={12} tintColor={C.tertiary} />
                <Text style={s.noteText}>{w.part.text}</Text>
              </View>
            ),
          )}
        </View>
      </Collapse>
    </Animated.View>
  );
}

export function FileChip({ file }: { file: Pick<FileDTO, 'id' | 'name' | 'size' | 'mediaType'> }) {
  const isImage = file.mediaType.startsWith('image/');
  return (
    <Pressable
      style={s.file}
      onPress={() => {
        haptic.tap();
        openFile(file.id, file.name);
      }}>
      {isImage ? (
        <Image source={{ uri: fileUrl(file.id), headers: authHeaders() }} style={s.thumb} contentFit="cover" />
      ) : (
        <View style={[s.thumb, s.thumbIcon]}>
          <SymbolView name="doc.fill" size={18} tintColor={C.accent} />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={s.fileName} numberOfLines={1}>
          {file.name}
        </Text>
        <Text style={s.fileSub}>{bytes(file.size)}</Text>
      </View>
      <SymbolView name="eye" size={15} tintColor={C.tertiary} />
    </Pressable>
  );
}

function HtmlCard({ part }: { part: HtmlPart }) {
  return (
    <Pressable
      style={s.file}
      onPress={() => {
        openHtml(part.title, part.html);
      }}>
      <View style={[s.thumb, s.thumbIcon]}>
        <SymbolView name="rectangle.on.rectangle" size={18} tintColor={C.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.fileName} numberOfLines={1}>
          {part.title || 'Ansicht'}
        </Text>
        <Text style={s.fileSub}>Ansicht öffnen</Text>
      </View>
      <SymbolView name="chevron.right" size={13} tintColor={C.tertiary} />
    </Pressable>
  );
}

function SegView({
  seg,
  files,
  byId,
}: {
  seg: Seg;
  live: Live;
  doneLabel: string;
  files: Map<string, FileDTO>;
  byId?: Map<string, MessageDTO>;
}) {
  // The work is not shown in the chat; the menu under the answer opens the work log.
  return (
    <Animated.View layout={layout} style={{ gap: 10 }}>
      {seg.body.map((b) =>
        b.kind === 'text' ? (
          <Animated.View key={b.key} entering={bubbleIn}>
            <View style={s.botBubble}>
              <SelectableMarkdown text={b.text} />
            </View>
            <Reactions m={byId?.get(b.messageId)} />
          </Animated.View>
        ) : (
          <HtmlCard key={b.key} part={b.part} />
        ),
      )}
      {seg.fileIds.map((id) => {
        const f = files.get(id);
        return f ? <FileChip key={id} file={f} /> : null;
      })}
    </Animated.View>
  );
}

const NOTICE_ICON: Record<NoticePart['kind'], { icon: SFSymbol; color?: ColorValue }> = {
  checkpoint: { icon: 'flag' },
  paused: { icon: 'pause.circle', color: C.orange },
  resumed: { icon: 'play.circle', color: C.green },
  cancelled: { icon: 'stop.circle' },
  budget: { icon: 'exclamationmark.triangle', color: C.orange },
  error: { icon: 'exclamationmark.triangle.fill', color: C.red },
  steering: { icon: 'bubble.left' },
  done: { icon: 'checkmark.circle' },
  wake: { icon: 'clock' },
  trigger: { icon: 'clock' },
  thread: { icon: 'number' },
  botmsg: { icon: 'paperplane' },
  takeover: { icon: 'globe', color: C.orange },
};

export function NoticeRow({ part }: { part: NoticePart }) {
  const { openThread } = useNav();
  const { bots } = useData();
  if (part.kind === 'botmsg') {
    const from = bots.find((b) => b.id === part.from) ?? null;
    const to = bots.find((b) => b.id === part.to) ?? null;
    const id = part.threadId;
    return (
      <Pressable onPress={() => id && openThread(id)} style={({ pressed }) => [s.botMsg, pressed && { opacity: 0.75 }]}>
        <View style={s.botMsgWho}>
          <BotFace bot={from} size={18} />
          <SymbolView name="arrow.right" size={11} tintColor={C.tertiary} />
          <BotFace bot={to} size={18} />
          <Text style={s.botMsgNames}>
            {from?.name ?? 'Bot'} an {to?.name ?? 'Bot'}
          </Text>
        </View>
        <Text style={s.botMsgText} numberOfLines={3}>
          {part.text}
        </Text>
      </Pressable>
    );
  }
  if (part.kind === 'thread' && part.threadId) {
    const id = part.threadId;
    return (
      <Pressable onPress={() => openThread(id)} style={({ pressed }) => [s.threadCard, pressed && { opacity: 0.75 }]}>
        <View style={s.threadMark}>
          <Text style={s.threadHash}>#</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.threadKicker}>Neuer Chat</Text>
          <Text style={s.threadTitle} numberOfLines={1}>
            {part.text}
          </Text>
        </View>
        <SymbolView name="chevron.right" size={14} tintColor={C.tertiary} />
      </Pressable>
    );
  }
  const n = NOTICE_ICON[part.kind];
  return (
    <View style={s.notice}>
      <SymbolView name={n.icon} size={13} tintColor={n.color ?? C.secondary} />
      <Text style={[s.noticeText, n.color ? { color: n.color } : null]}>{part.text}</Text>
    </View>
  );
}

export function UserBubble({
  m,
  files,
  reply,
  pending,
}: {
  m: MessageDTO;
  files: Map<string, FileDTO>;
  reply?: MessageDTO | null;
  pending?: boolean;
}) {
  const text = m.parts
    .filter((p) => p.type === 'text')
    .map((p) => p.text)
    .join('\n');
  const attached = m.parts.filter((p) => p.type === 'file');
  const replyText = reply?.parts
    .filter((p) => p.type === 'text')
    .map((p) => p.text)
    .join('');
  const actions = useThreadActions();
  return (
    <View style={s.userWrap}>
      {attached.map((p) => (
        <View key={p.fileId} style={{ width: '80%' }}>
          <FileChip file={files.get(p.fileId) ?? { id: p.fileId, name: p.name, size: p.size, mediaType: p.mediaType }} />
        </View>
      ))}
      {!!text && (
        <NativeMenu
          items={[
            { label: 'Kopieren', icon: 'doc.on.doc', run: () => copy(text) },
            ...(actions
              ? [
                  { label: 'Bearbeiten', icon: 'pencil' as const, run: () => actions.edit(text) },
                  { label: 'Erneut senden', icon: 'arrow.clockwise' as const, run: () => actions.resend(text) },
                ]
              : []),
          ]}>
          <Pressable>
            {/* Layout on an inner View: the context menu trigger can drop the Pressable's style. */}
            <View style={s.bubble}>
              <Text style={s.bubbleText}>{text}</Text>
            </View>
          </Pressable>
        </NativeMenu>
      )}
      <Reactions m={m} align="right" />
      {m.kind === 'steering' && (
        <View style={s.steerState}>
          {pending ? (
            <View style={s.steerDot} />
          ) : (
            <SymbolView name="checkmark" size={10} tintColor={C.tertiary} weight="bold" />
          )}
          <Text style={s.steerText}>
            {pending ? 'Liest BibuWork am nächsten Prüfpunkt' : 'Während der Arbeit übernommen'}
          </Text>
        </View>
      )}
      {!!replyText?.trim() && (
        <View style={s.reply}>
          <SymbolView name="bubble.left" size={13} tintColor={C.tertiary} />
          <View style={{ flex: 1 }}>
            <Markdown text={replyText} muted />
          </View>
        </View>
      )}
    </View>
  );
}

/** One job: all its segments, steering messages and notices, like JobBlock in the web app. */
export function JobGroup({
  jobId,
  ms,
  job,
  files,
  isLast = false,
  bot = null,
  allText = false,
}: {
  jobId: string | null;
  ms: MessageDTO[];
  job: JobDTO | null;
  files: Map<string, FileDTO>;
  /** The newest job of the chat: its answer can be regenerated. */
  isLast?: boolean;
  /** In a group chat: the Bot that answered, shown above the answer. */
  bot?: BotDTO | null;
  /** Show all text of the work (a subagent's run). */
  allText?: boolean;
}) {
  const own = job && jobId && job.id === jobId ? job : null;
  const active = !!own && ['running', 'queued', 'paused', 'waiting'].includes(own.status);
  const live: Live =
    active && own
      ? { state: own.status === 'paused' ? 'paused' : own.status === 'waiting' ? 'waiting' : 'running' }
      : null;
  const pieces = buildPieces(ms, allText);
  const byId = new Map(ms.map((m) => [m.id, m]));
  const lastSay = [...ms].reverse().find((m) => m.kind === 'say');
  const work = pieces.some((p) => p.kind === 'seg' && p.work.some((w) => w.kind === 'step'));
  const segs = pieces.filter((p): p is Seg => p.kind === 'seg');
  const lastSeg = segs[segs.length - 1] ?? null;
  const lastMessageAt = ms[ms.length - 1]?.createdAt ?? null;
  const doneLabel = (sg: Seg): string => {
    const isLast = sg === lastSeg;
    const end = sg.end ?? (isLast ? (own?.finishedAt ?? lastMessageAt) : null) ?? sg.start;
    const dur = fmtDuration(new Date(end).getTime() - new Date(sg.start).getTime());
    const steps = sg.work.filter((w) => w.kind === 'step').length;
    if (isLast && own?.status === 'cancelled') return `Abgebrochen nach ${dur}`;
    if (isLast && own?.status === 'failed') return `Fehlgeschlagen nach ${dur}`;
    return `Gearbeitet für ${dur}${steps ? ` · ${steps} ${steps === 1 ? 'Schritt' : 'Schritte'}` : ''}`;
  };
  // The answer text of this job (all text parts), for copy, share and "new chat from here".
  const answer = segs
    .flatMap((sg) => sg.body)
    .map((b) => (b.kind === 'text' ? b.text : ''))
    .filter(Boolean)
    .join('\n\n');
  // Nothing to show yet while the Bot starts: the status above the chat bar says it works.
  const visible = pieces.some((p) => p.kind !== 'seg' || p.body.length > 0 || p.fileIds.length > 0);
  if (!visible) return null;
  return (
    <View style={{ gap: 14 }}>
      {bot && (
        <View style={s.botHead}>
          <BotFace bot={bot} size={22} />
          <Text style={s.botName}>{bot.name}</Text>
        </View>
      )}
      {pieces.map((p) => {
        switch (p.kind) {
          case 'seg':
            return <SegView key={p.key} seg={p} live={p === lastSeg ? live : null} doneLabel={doneLabel(p)} files={files} byId={byId} />;
          case 'steer':
            return <UserBubble key={p.key} m={p.m} files={files} reply={p.reply} pending={active && !p.read} />;
          case 'notice':
            return <NoticeRow key={p.key} part={p.part} />;
          case 'reply':
            return (
              <View key={p.key} style={s.reply}>
                <SymbolView name="bubble.left" size={13} tintColor={C.tertiary} />
                <View style={{ flex: 1 }}>
                  <Markdown text={p.m.parts.map((x) => (x.type === 'text' ? x.text : '')).join('')} muted />
                </View>
              </View>
            );
        }
      })}
      {!active && (answer || work) && (
        <AnswerActions
          text={answer}
          isLast={isLast}
          reactTo={lastSay?.id ?? null}
          myReaction={lastSay?.reactions?.find((r) => r.by === 'user')?.emoji ?? null}
          jobId={jobId}
        />
      )}
    </View>
  );
}

/** Emoji reactions under a message; tap one to add or remove yours. */
export function Reactions({ m, align = 'left' }: { m: MessageDTO | null | undefined; align?: 'left' | 'right' }) {
  const { bots } = useData();
  const actions = useThreadActions();
  const list = m?.reactions ?? [];
  if (!m || !list.length) return null;
  const groups = new Map<string, string[]>();
  for (const r of list) groups.set(r.emoji, [...(groups.get(r.emoji) ?? []), r.by]);
  return (
    <View style={[s.reacts, align === 'right' && { alignSelf: 'flex-end' }]}>
      {[...groups.entries()].map(([emoji, by]) => (
        <Pressable key={emoji} onPress={() => actions?.react(m.id, emoji)} style={[s.reactChip, by.includes('user') && s.reactMine]}>
          <Text style={s.reactEmoji}>{emoji}</Text>
          {by
            .filter((x) => x !== 'user')
            .slice(0, 3)
            .map((id) => (
              <BotFace key={id} bot={bots.find((b) => b.id === id) ?? null} size={14} />
            ))}
          {by.length > 1 && <Text style={s.reactCount}>{by.length}</Text>}
        </Pressable>
      ))}
    </View>
  );
}

/** A message another Bot sent (message_bot), or its answer coming back. */
export function BotNote({ m, bot }: { m: MessageDTO; bot: BotDTO | null }) {
  const text = m.parts.map((x) => (x.type === 'text' ? x.text : '')).join('\n').trim();
  return (
    <View style={s.botNote}>
      <BotFace bot={bot} size={24} />
      <View style={s.noteBody}>
        <Text style={s.noteHead}>
          <Text style={s.noteName}>{bot?.name ?? 'Ein Bot'}</Text> schreibt
        </Text>
        {!!text && <Markdown text={text} />}
      </View>
    </View>
  );
}

/** Older messages were summarized for the model; they stay visible above. */
export function SummaryRow({ m }: { m: MessageDTO }) {
  const [open, setOpen] = useState(false);
  const text = m.parts.map((x) => (x.type === 'text' ? x.text : '')).join('\n');
  return (
    <View>
      <Pressable onPress={() => setOpen(!open)} style={s.summaryLine}>
        <View style={s.summaryRule} />
        <SymbolView name="brain" size={13} tintColor={C.tertiary} />
        <Text style={s.summaryText}>Ältere Nachrichten zusammengefasst</Text>
        <SymbolView name={open ? 'chevron.up' : 'chevron.down'} size={11} tintColor={C.tertiary} />
        <View style={s.summaryRule} />
      </Pressable>
      {open && (
        <View style={s.summaryBody}>
          <Markdown text={text} muted />
        </View>
      )}
    </View>
  );
}

// Messages pop in softly, like in a messenger.
const bubbleIn = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 10 }, { scale: 0.94 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
}).duration(320);

/** A Bot that works right now: its face and three hopping dots, like someone typing. */
export function TypingBubble({ bot, showName = false }: { bot: BotDTO; showName?: boolean }) {
  return (
    <Animated.View entering={FadeIn.duration(220)} style={s.typingRow}>
      <BibuLogo size={30} color={bot.color} eyes={bot.eyes} shape={bot.shape} accessory={bot.accessory} mood="busy" />
      <View style={{ gap: 4 }}>
        {showName && <Text style={s.botName}>{bot.name}</Text>}
        <View style={[s.botBubble, s.typingBubble]}>
          {[0, 1, 2].map((i) => (
            <TypingDot key={i} delay={i * 150} />
          ))}
        </View>
      </View>
    </Animated.View>
  );
}

function TypingDot({ delay }: { delay: number }) {
  const y = useSharedValue(0);
  useEffect(() => {
    y.value = withDelay(delay, withRepeat(withSequence(withTiming(-5, { duration: 300 }), withTiming(0, { duration: 300 }), withTiming(0, { duration: 600 })), -1));
  }, [delay, y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }], opacity: 0.45 + (-y.value / 5) * 0.55 }));
  return <Animated.View style={[s.typingDot, style]} />;
}

/** Shown while a freshly started job has not produced a message yet. */
export function PendingWork() {
  return (
    <View style={s.workHead}>
      <View style={s.workSpin}>
        <Glyph kind="think" active color={C.tertiary} />
      </View>
      <ShimmerText text="Denkt nach" style={s.workLabel} />
    </View>
  );
}

// Bubbles like the web app: your messages in indigo, the Bots' in a quiet grey.
const ME_BUBBLE = '#5E5CE6';
const BOT_BUBBLE = DynamicColorIOS({ light: '#EEEEF1', dark: '#262626' });

const s = StyleSheet.create({
  typingRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  typingBubble: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 14 },
  typingDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.tertiary },
  botMsg: { alignSelf: 'flex-start', maxWidth: '92%', gap: 5, padding: 12, borderRadius: 16, borderCurve: 'continuous', borderWidth: 1, borderStyle: 'dashed', borderColor: C.separator },
  botMsgWho: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  botMsgNames: { fontSize: 13, fontWeight: '600', color: C.secondary, marginLeft: 3 },
  botMsgText: { fontSize: 15, color: C.label },
  reacts: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: -6, paddingHorizontal: 10 },
  reactChip: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 26, paddingHorizontal: 8, borderRadius: 13, backgroundColor: C.cell, borderWidth: StyleSheet.hairlineWidth, borderColor: C.separator },
  reactMine: { borderColor: C.accent, borderWidth: 1 },
  reactEmoji: { fontSize: 14 },
  reactCount: { fontSize: 12, fontWeight: '600', color: C.secondary },
  botBubble: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 22,
    borderCurve: 'continuous',
    backgroundColor: BOT_BUBBLE,
  },
  workPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    alignSelf: 'flex-start',
    height: 30,
    paddingLeft: 5,
    paddingRight: 11,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.separator,
    backgroundColor: C.cell,
  },
  workIcons: { flexDirection: 'row', alignItems: 'center' },
  workIcon: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: C.fill, borderWidth: 1.5, borderColor: C.cell },
  threadCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, paddingRight: 14, borderRadius: 16, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth, borderColor: C.separator, backgroundColor: C.cell, alignSelf: 'flex-start', maxWidth: '100%' },
  threadMark: { width: 38, height: 38, borderRadius: 11, borderCurve: 'continuous', backgroundColor: C.fill, alignItems: 'center', justifyContent: 'center' },
  threadHash: { fontSize: 20, fontWeight: '800', color: C.accent },
  threadKicker: { fontSize: 12, color: C.secondary },
  threadTitle: { fontSize: 16, fontWeight: '600', color: C.label },
  botHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: -4 },
  botName: { fontSize: 15, fontWeight: '700', color: C.label },
  botNote: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  noteBody: { flex: 1, padding: 12, borderRadius: 16, borderCurve: 'continuous', borderWidth: 1, borderStyle: 'dashed', borderColor: C.separator },
  noteHead: { fontSize: 13, color: C.secondary, marginBottom: 4 },
  noteName: { fontWeight: '700', color: C.label },
  summaryLine: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 },
  summaryRule: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: C.separator },
  summaryText: { fontSize: 13, color: C.tertiary },
  summaryBody: { marginTop: 8, padding: 14, borderRadius: 14, borderCurve: 'continuous', backgroundColor: C.fill },
  workHead: { flexDirection: 'row', alignItems: 'center', gap: 9, alignSelf: 'flex-start', maxWidth: '100%', minHeight: 30 },
  workSpin: { width: 16, height: 16, alignItems: 'center', justifyContent: 'center' },
  workLabel: { fontSize: 14.5, color: C.secondary },
  workList: {
    marginLeft: 7,
    paddingLeft: 16,
    borderLeftWidth: 1,
    borderLeftColor: C.separator,
    marginTop: 2,
  },
  stepHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  stepLabel: { fontSize: 14, color: C.secondary, flexShrink: 0, maxWidth: '62%' },
  stepMeta: { flex: 1, fontFamily: MONO, fontSize: 11.5, color: C.tertiary },
  prose: { fontFamily: undefined, fontSize: 13 },
  detail: {
    marginLeft: 25,
    marginTop: 2,
    marginBottom: 8,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderCurve: 'continuous',
    backgroundColor: C.fill,
    gap: 4,
  },
  detailRow: { flexDirection: 'row', gap: 14 },
  detailKey: { fontSize: 12.5, color: C.tertiary, minWidth: 64 },
  detailVal: { flex: 1, fontSize: 12.5, color: C.secondary },
  mono: { fontFamily: MONO, fontSize: 11.5 },
  out: {
    marginLeft: 25,
    marginBottom: 8,
    padding: 10,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: C.fill,
    fontFamily: MONO,
    fontSize: 11.5,
    lineHeight: 16,
    color: C.secondary,
    maxHeight: 260,
  },
  shot: { marginLeft: 25, marginBottom: 8, aspectRatio: 16 / 10, borderRadius: 10, backgroundColor: C.fill },
  thoughtBody: { marginLeft: 25, marginBottom: 8 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
  noteText: { fontSize: 13, color: C.tertiary, flex: 1 },
  file: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 16,
    borderCurve: 'continuous',
    backgroundColor: C.cell,
  },
  thumb: { width: 40, height: 40, borderRadius: 10, backgroundColor: C.fill },
  thumbIcon: { alignItems: 'center', justifyContent: 'center' },
  fileName: { fontSize: 15, fontWeight: '500', color: C.label },
  fileSub: { fontSize: 13, color: C.secondary },
  notice: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 20 },
  noticeText: { fontSize: 13, color: C.secondary, textAlign: 'center', flexShrink: 1 },
  userWrap: { alignItems: 'flex-end', gap: 6 },
  bubble: {
    maxWidth: '85%',
    backgroundColor: ME_BUBBLE,
    borderRadius: 22,
    borderCurve: 'continuous',
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  bubbleText: { color: '#fff', fontSize: 16, lineHeight: 22 },
  steerState: { flexDirection: 'row', alignItems: 'center', gap: 6, marginRight: 6 },
  steerDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.accent },
  steerText: { fontSize: 12, color: C.tertiary },
  reply: { alignSelf: 'stretch', flexDirection: 'row', gap: 8, paddingRight: 40 },
});
