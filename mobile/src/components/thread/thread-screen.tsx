import { Button, Divider } from '@expo/ui/swift-ui';
import { GlassView } from 'expo-glass-effect';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Animated, { FadeInDown, FadeOut, useAnimatedKeyboard, useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EdgeFade, ROUND, RoundButton, RoundMenu } from '@/components/shell/chrome';
import { BibuLogo } from '@/components/bibu-logo';
import { ApprovalCard } from '@/components/thread/approval-card';
import { ThreadActionsContext, type ThreadActions } from '@/components/thread/actions';
import { setAskHandler } from '@/lib/viewer';
import { Composer, type Attachment, type ComposerHandle } from '@/components/thread/composer';
import { SelectionContext } from '@/components/thread/selectable-text';
import { ScreenCard, type ScreenState } from '@/components/thread/screen-card';
import { BotNote, JobGroup, NoticeRow, SummaryRow, TypingBubble, UserBubble, workStatus } from '@/components/thread/timeline';
import { ShimmerText } from '@/components/thread/glyph';
import { BotFace, BotStack } from '@/components/bot-face';
import { api, subscribe } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useData } from '@/lib/data';
import { relTime } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useNav } from '@/lib/nav';
import { C } from '@/lib/theme';
import { groupMessages, type Group } from '@/lib/timeline';
import type {
  ApprovalDTO,
  BotDTO,
  FileDTO,
  JobDTO,
  MessageDTO,
  PermissionMode,
  ProviderId,
  ThreadDetail,
  ThreadDTO,
  ThreadEvent,
} from '@/lib/types';

function appendDelta(m: MessageDTO, kind: 'text' | 'reasoning', delta: string): MessageDTO {
  const parts = [...m.parts];
  const last = parts[parts.length - 1];
  if (last && last.type === kind) parts[parts.length - 1] = { ...last, text: last.text + delta };
  else parts.push(kind === 'text' ? { type: 'text', text: delta } : { type: 'reasoning', text: delta });
  return { ...m, parts };
}

const ACTIVE = ['queued', 'running', 'paused', 'waiting'];

export function reduceThread(d: ThreadDetail | null, e: ThreadEvent): ThreadDetail | null {
  if (!d) return d;
  switch (e.type) {
    case 'message.created': {
      const m = (e as { message: MessageDTO }).message;
      return d.messages.some((x) => x.id === m.id) ? d : { ...d, messages: [...d.messages, m] };
    }
    case 'message.deleted':
      return { ...d, messages: d.messages.filter((m) => m.id !== (e as unknown as { messageId: string }).messageId) };
    case 'message.updated': {
      const m = (e as { message: MessageDTO }).message;
      const exists = d.messages.some((x) => x.id === m.id);
      return { ...d, messages: exists ? d.messages.map((x) => (x.id === m.id ? m : x)) : [...d.messages, m] };
    }
    case 'message.delta':
    case 'message.reasoning': {
      const { messageId, delta } = e as { messageId: string; delta: string };
      const kind = e.type === 'message.delta' ? 'text' : 'reasoning';
      return { ...d, messages: d.messages.map((x) => (x.id === messageId ? appendDelta(x, kind, delta) : x)) };
    }
    case 'job.updated': {
      // Several Bots can work at once: keep every unfinished job of the chat.
      const job = (e as { job: JobDTO }).job;
      const others = (d.jobs ?? []).filter((j) => j.id !== job.id);
      return { ...d, job, jobs: ACTIVE.includes(job.status) ? [job, ...others] : others };
    }
    case 'thread.updated':
      return { ...d, thread: (e as { thread: ThreadDTO }).thread };
    case 'approval': {
      const a = (e as { approval: ApprovalDTO }).approval;
      const rest = d.approvals.filter((x) => x.id !== a.id);
      return { ...d, approvals: a.status === 'pending' ? [...rest, a] : rest };
    }
  }
  return d;
}

export function ThreadScreen({
  initialId,
  projectId: initialProject,
  initialDraft,
  kind: newKind = 'chat',
}: {
  initialId: string | null;
  projectId?: string;
  /** Text to put into the chat bar right away (used by "Neuer Chat von hier"). */
  initialDraft?: string;
  /** For a new chat: a normal chat or a quick chat. */
  kind?: 'chat';
}) {
  const { me } = useAuth();
  const { threads, bots, models, upsertThread, removeThread } = useData();
  const { openDrawer, openPanel, adopt, newChat, openThread } = useNav();
  const insets = useSafeAreaInsets();
  const keyboard = useAnimatedKeyboard();
  const [threadId, setThreadId] = useState<string | null>(initialId);
  const [detail, setDetail] = useState<ThreadDetail | null>(null);
  const [screen, setScreen] = useState<ScreenState>({ active: false, expiresAt: null, frame: null });
  const [draft, setDraft] = useState<{ mode: PermissionMode; provider: ProviderId | null; model: string | null }>({
    mode: me?.settings.defaultPermissionMode ?? 'text',
    provider: null,
    model: null,
  });

  const thread = detail?.thread ?? threads.find((t) => t.id === threadId) ?? null;
  const mainBot = bots[0] ?? null;
  const projectId = thread?.projectId ?? initialProject ?? mainBot?.id ?? null;
  const project = bots.find((p) => p.id === projectId);
  const members = (thread ? thread.botIds : projectId ? [projectId] : []).map((id) => bots.find((b) => b.id === id)).filter((b): b is BotDTO => !!b);
  const group = members.length > 1;
  const chatKind = thread?.kind ?? newKind;

  const load = useCallback(async () => {
    if (!threadId) return;
    const d = await api<ThreadDetail>(`/threads/${threadId}`);
    setDetail(d);
    upsertThread(d.thread);
    api<{ active: boolean; expiresAt: string | null }>(`/threads/${threadId}/screen`)
      .then((sc) => setScreen((prev) => ({ ...prev, active: sc.active, expiresAt: sc.expiresAt })))
      .catch(() => {});
  }, [threadId, upsertThread]);

  useEffect(() => {
    if (!threadId) return;
    return subscribe<ThreadEvent>(
      `/threads/${threadId}/events`,
      (e) => {
        setDetail((d) => reduceThread(d, e));
        if (e.type === 'files.changed') load().catch(() => {});
        if (e.type === 'screen.state') {
          const st = e as unknown as { active: boolean; expiresAt: string | null };
          setScreen((prev) => ({ ...prev, active: st.active, expiresAt: st.expiresAt }));
        }
        if (e.type === 'screen.frame') {
          const fr = e as unknown as { data: string };
          setScreen((prev) => ({ ...prev, frame: fr.data }));
        }
        if (e.type === 'thread.updated') upsertThread((e as { thread: ThreadDTO }).thread);
        if (e.type === 'job.updated') {
          const st = (e as { job: JobDTO }).job.status;
          if (st === 'done' || st === 'failed' || st === 'cancelled') load().catch(() => {});
        }
      },
      () => {
        load().catch(() => {});
      },
    );
  }, [threadId, load, upsertThread]);

  const mode = thread?.permissionMode ?? draft.mode;
  const provider = thread ? thread.provider : draft.provider;
  const model = thread ? thread.model : draft.model;
  const providerInfo = models?.providers.find((p) => p.id === (provider ?? models.defaultProvider));
  const modelName =
    providerInfo?.models.find((m) => m.id === (model ?? providerInfo.defaultModel))?.name ??
    model ??
    providerInfo?.defaultModel ??
    'Modell';

  const patch = async (body: Record<string, unknown>) => {
    if (!threadId) return;
    haptic.tap();
    try {
      const t = await api<ThreadDTO>(`/threads/${threadId}`, { method: 'PATCH', body });
      upsertThread(t);
      setDetail((d) => (d ? { ...d, thread: t } : d));
    } catch (e) {
      Alert.alert('Fehler', e instanceof Error ? e.message : String(e));
    }
  };

  const setMode = (m: PermissionMode) => {
    haptic.select();
    if (threadId) patch({ permissionMode: m });
    else setDraft((d) => ({ ...d, mode: m }));
  };
  const setModel = (p: ProviderId | null, m: string | null) => {
    haptic.select();
    if (threadId) patch({ provider: p, model: m });
    else setDraft((d) => ({ ...d, provider: p, model: m }));
  };

  const rename = () =>
    Alert.prompt(thread?.kind === 'chat' ? 'Thema ändern' : 'Umbenennen', undefined, (t) => t?.trim() && patch({ title: t.trim() }), 'plain-text', thread?.title);

  const remove = () =>
    Alert.alert('Chat löschen?', 'Der Verlauf wird gelöscht.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Löschen',
        style: 'destructive',
        onPress: async () => {
          if (!threadId) return;
          await api(`/threads/${threadId}`, { method: 'DELETE' }).catch(() => {});
          removeThread(threadId);
          newChat();
        },
      },
    ]);

  const send = async (text: string, attachments: Attachment[]) => {
    let tid = threadId;
    if (!tid) {
      const t = await api<ThreadDTO>('/threads', {
        body: { projectId, kind: newKind, permissionMode: draft.mode, provider: draft.provider, model: draft.model },
      });
      upsertThread(t);
      tid = t.id;
      setDetail({ thread: t, messages: [], job: null, files: [], approvals: [] });
      setThreadId(t.id);
      adopt(t.id);
    }
    const fileIds: string[] = [];
    if (attachments.length) {
      const form = new FormData();
      for (const a of attachments) form.append('file', { uri: a.uri, name: a.name, type: a.mimeType } as unknown as Blob);
      const up = await api<FileDTO[]>(`/threads/${tid}/uploads`, { form });
      fileIds.push(...up.map((f) => f.id));
      setDetail((d) => (d ? { ...d, files: [...d.files, ...up] } : d));
    }
    const r = await api<{ message: MessageDTO }>(`/threads/${tid}/messages`, { body: { text, fileIds } });
    atBottom.current = true;
    setDetail((d) =>
      d && !d.messages.some((m) => m.id === r.message.id) ? { ...d, messages: [...d.messages, r.message] } : d,
    );
  };

  const jobAction = async (action: 'pause' | 'resume' | 'cancel') => {
    if (!threadId) return;
    if (action === 'cancel') haptic.firm();
    else haptic.tap();
    try {
      const job = await api<JobDTO>(`/threads/${threadId}/job`, { body: { action } });
      setDetail((d) => (d ? { ...d, job } : d));
    } catch (e) {
      Alert.alert('Fehler', e instanceof Error ? e.message : String(e));
    }
  };

  const groups = detail ? groupMessages(detail.messages) : [];
  const files = new Map((detail?.files ?? []).map((f) => [f.id, f]));
  const job = detail?.job ?? null;
  const running = (detail?.jobs ?? []).filter((j) => ACTIVE.includes(j.status));
  const activeList = running.length ? running : job && ACTIVE.includes(job.status) ? [job] : [];
  const active = activeList.length > 0;
  const working = activeList.some((j) => j.status === 'running' || j.status === 'queued');
  // Every Bot that works right now, with what it does.
  const workers = activeList
    .map((j) => {
      const b = bots.find((x) => x.id === (j.botId ?? thread?.projectId)) ?? project ?? null;
      const ms = (detail?.messages ?? []).filter((m) => m.jobId === j.id);
      return b ? { job: j, bot: b, text: workStatus(ms, j) } : null;
    })
    .filter((w): w is NonNullable<typeof w> => w !== null);
  const lastGroup = groups[groups.length - 1];
  const thinking = working && lastGroup?.type !== 'job';
  const approvals = (detail?.approvals ?? []).filter((a) => a.status === 'pending');
  // Subagents started from this chat during the running turn.
  const subs = threadId && active && job?.startedAt ? threads.filter((t) => t.kind === 'sub' && t.parentThreadId === threadId && t.createdAt >= job.startedAt!) : [];
  const subsRunning = subs.filter((x) => x.status === 'running' || x.status === 'waiting' || x.status === 'paused').length;
  const [cardOpen, setCardOpen] = useState(true);

  const spacer = useAnimatedStyle(() => ({ height: Math.max(keyboard.height.value, insets.bottom) }));
  // The chat bar floats over the list; the list reserves its height (plus keyboard) at the end,
  // so messages scroll underneath the glass instead of stopping at an opaque box.
  const [barH, setBarH] = useState(110);
  const listEnd = useAnimatedStyle(() => ({ height: barH + Math.max(keyboard.height.value, insets.bottom) + 12 }));
  const centerShift = useAnimatedStyle(() => ({
    paddingBottom: barH + Math.max(keyboard.height.value, insets.bottom),
  }));

  // Normal (not inverted) list that sticks to the bottom while new output streams in.
  const listRef = useRef<FlatList<Group>>(null);
  const atBottom = useRef(true);
  const firstLayout = useRef(true);
  useEffect(() => {
    if (atBottom.current) listRef.current?.scrollToEnd({ animated: true });
  }, [approvals.length, thinking]);

  // Message actions: edit or resend own messages, regenerate the last answer, ask about a selection,
  // start a new chat from an answer.
  const composerRef = useRef<ComposerHandle>(null);
  const [selection, setSelection] = useState<string | null>(null);
  useEffect(() => {
    if (initialDraft) composerRef.current?.setText(initialDraft);
  }, [initialDraft]);
  // "Dazu fragen" in the file viewer quotes into this chat's composer.
  useEffect(() => {
    setAskHandler((t) => composerRef.current?.quote(t));
    return () => setAskHandler(null);
  }, []);
  const lastUserText = [...(detail?.messages ?? [])]
    .reverse()
    .find((m) => m.role === 'user' && m.kind !== 'steering')
    ?.parts.filter((p) => p.type === 'text')
    .map((p) => p.text)
    .join("\n");
  const actions: ThreadActions = {
    ask: (t) => composerRef.current?.quote(t),
    edit: (t) => composerRef.current?.setText(t),
    resend: (t) => {
      send(t, []).catch(() => {});
    },
    retry: lastUserText && !active ? () => send(lastUserText, []).catch(() => {}) : null,
    react: (messageId, emoji) => {
      haptic.select();
      if (!threadId) return;
      api(`/threads/${threadId}/messages/${messageId}/react`, { body: { emoji } }).catch(() => {});
    },
    workLog: (jobId) => {
      if (threadId) router.push({ pathname: '/worklog', params: { thread: threadId, job: jobId } });
    },
    branch: (t) => {
      const quoted = t.length > 1800 ? `${t.slice(0, 1800)} …` : t;
      newChat(
        projectId ?? undefined,
        `${quoted
          .split('\n')
          .map((l) => `> ${l}`)
          .join('\n')}\n\n`,
      );
    },
  };
  const lastJobKey = [...groups].reverse().find((g) => g.type === 'job')?.key;

  const renderGroup = ({ item }: { item: Group }) => {
    if (item.type === 'user' && item.m.kind === 'summary') return <SummaryRow m={item.m} />;
    if (item.type === 'user' && item.m.kind === 'bot') return <BotNote m={item.m} bot={bots.find((b) => b.id === item.m.botId) ?? null} />;
    if (item.type === 'user') return <UserBubble m={item.m} files={files} />;
    if (item.type === 'notice') {
      const p = item.m.parts[0];
      return p?.type === 'notice' ? <NoticeRow part={p} /> : null;
    }
    const answeredBy = item.ms.find((m) => m.role === 'assistant' && m.botId)?.botId ?? (job && job.id === item.jobId ? job.botId : null);
    return (
      <JobGroup
        jobId={item.jobId}
        ms={item.ms}
        job={job}
        files={files}
        isLast={item.key === lastJobKey}
        bot={group ? (bots.find((b) => b.id === answeredBy) ?? null) : null}
        allText={isSub}
      />
    );
  };

  const empty = !detail || detail.messages.length === 0;
  const isSub = thread?.kind === 'sub';
  const title = thread ? (thread.kind === 'dm' ? (project?.name ?? thread.title) : thread.title) : 'Neuer Chat';
  const subtitle = thread
    ? thread.kind === 'dm'
      ? project?.label || 'Privater Chat'
      : thread.kind === 'sub'
        ? `Subagent von ${project?.name ?? 'Bibu'}`
        : thread.kind === 'chat' && thread.topic.trim()
          ? thread.topic
          : group
            ? members.map((m) => m.name).join(', ')
            : (project?.name ?? '')
    : `mit ${project?.name ?? 'Bibu'}`;
  const firstName = (me?.user.name ?? '').trim().split(/\s+/)[0] ?? '';
  const recent = undefined as ThreadDTO | undefined;
  const topPad = insets.top + ROUND + 18;

  return (
    <ThreadActionsContext value={actions}>
    <SelectionContext value={setSelection}>
    <View style={s.root}>
      {threadId && !detail ? (
        <View style={s.center}>
          <ActivityIndicator />
        </View>
      ) : empty && !thinking ? (
        <Animated.View style={[s.center, centerShift]}>
          <View style={s.logoWrap}>
            <BibuLogo size={84} color={project?.color} eyes={project?.eyes} shape={project?.shape} accessory={project?.accessory} />
          </View>
          <Text style={s.emptyTitle}>
            {chatKind === 'dm'
              ? `${greeting(firstName)}, hier ist ${project?.name ?? 'Bibu'}`
              : thread?.kind === 'chat'
                ? thread.title
                : greeting(firstName)}
          </Text>
          <Text style={s.emptyText}>
            {chatKind === 'dm'
              ? 'Euer privater Chat läuft einfach weiter. Wichtiges merkt sich der Bot.'
              : thread?.kind === 'chat'
                ? `${thread.topic.trim() ? `${thread.topic.trim()}. ` : ''}${group ? `Mit ${members.map((m) => m.name).join(', ')}. Jeder Bot liest mit, @Name spricht einen direkt an.` : `Mit ${project?.name ?? 'Bibu'}.`}`
                : `Neuer Chat mit ${project?.name ?? 'Bibu'}. Schreib, worum es gehen soll.`}
          </Text>
        </Animated.View>
      ) : (
        <FlatList
          ref={listRef}
          data={groups}
          keyExtractor={(g) => g.key}
          renderItem={renderGroup}
          contentContainerStyle={[s.list, { paddingTop: topPad }]}
          contentInsetAdjustmentBehavior="never"
          scrollIndicatorInsets={{ top: topPad - insets.top, bottom: barH }}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          initialNumToRender={groups.length}
          onScroll={(e) => {
            const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
            atBottom.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 160;
          }}
          scrollEventThrottle={100}
          onLayout={() => atBottom.current && listRef.current?.scrollToEnd({ animated: false })}
          onContentSizeChange={() => {
            if (atBottom.current) listRef.current?.scrollToEnd({ animated: !firstLayout.current });
            firstLayout.current = false;
          }}
          ItemSeparatorComponent={() => <View style={{ height: 20 }} />}
          ListFooterComponent={
            <View style={{ gap: 12, paddingTop: 18 }}>
              {workers.map((w) => (
                <TypingBubble key={`typing-${w.job.id}`} bot={w.bot} showName={group} />
              ))}
              {approvals.map((a) => (
                <ApprovalCard
                  key={a.id}
                  approval={a}
                  onDecided={(x) =>
                    setDetail((d) => (d ? { ...d, approvals: d.approvals.filter((y) => y.id !== x.id) } : d))
                  }
                />
              ))}
              <Animated.View style={listEnd} />
            </View>
          }
        />
      )}

      <EdgeFade height={insets.top + ROUND + 34} />
      <View style={[s.top, { paddingTop: insets.top + 4 }]} pointerEvents="box-none">
        <RoundButton icon="line.3.horizontal" label="Seitenleiste" onPress={openDrawer} />
        <Pressable
          style={s.topCenter}
          disabled={!project}
          onPress={() => {
            if (!project) return;
            haptic.tap();
            if (isSub && thread?.parentThreadId) return openThread(thread.parentThreadId);
            if (group && thread) router.push({ pathname: '/new-chat', params: { thread: thread.id } });
            else router.push({ pathname: '/project/[id]', params: { id: project.id } });
          }}>
          {group ? <BotStack bots={members} size={24} /> : <BotFace bot={project} size={28} />}
          <View style={{ flexShrink: 1 }}>
            <Text style={s.topTitle} numberOfLines={1}>
              {title}
            </Text>
            {!!subtitle && (
              <Text style={s.topSub} numberOfLines={1}>
                {subtitle}
              </Text>
            )}
          </View>
        </Pressable>
        {thread ? (
          <RoundMenu icon="ellipsis" label="Mehr">
            <Button label="Arbeitsbereich" systemImage="sidebar.right" onPress={openPanel} />
            <Divider />
            {active && (
              <Button
                label={job?.status === 'paused' ? 'Fortsetzen' : 'Pausieren'}
                systemImage={job?.status === 'paused' ? 'play' : 'pause'}
                onPress={() => jobAction(job?.status === 'paused' ? 'resume' : 'pause')}
              />
            )}
            {active && (
              <Button label="Job abbrechen" systemImage="stop" role="destructive" onPress={() => jobAction('cancel')} />
            )}
            {active && <Divider />}
            {thread.kind === 'dm' && project && (
              <Button label={`${project.name} bearbeiten`} systemImage="pencil" onPress={() => router.push({ pathname: '/project-form', params: { id: project.id } })} />
            )}
            {thread.kind !== 'dm' && (
              <Button label="Bots im Chat" systemImage="person.2" onPress={() => router.push({ pathname: '/new-chat', params: { thread: thread.id } })} />
            )}
            {thread.kind !== 'dm' && (
              <Button
                label={thread.pinned ? 'Loslösen' : 'Anheften'}
                systemImage={thread.pinned ? 'pin.slash' : 'pin'}
                onPress={() => patch({ pinned: !thread.pinned })}
              />
            )}
            {thread.kind !== 'dm' && <Button label={thread.kind === 'chat' ? 'Thema ändern' : 'Umbenennen'} systemImage="pencil" onPress={rename} />}
            <Button label="Neuer Thread" systemImage="square.and.pencil" onPress={() => newChat(thread.projectId ?? undefined)} />
            <Divider />
            <Button label={thread.kind === 'dm' ? 'Verlauf löschen' : 'Löschen'} systemImage="trash" role="destructive" onPress={remove} />
          </RoundMenu>
        ) : (
          <View style={{ width: ROUND }} />
        )}
      </View>

      {threadId && (
        <ScreenCard
          threadId={threadId}
          state={screen}
          top={insets.top + ROUND + 14}
          onDismiss={() => setScreen({ active: false, expiresAt: null, frame: null })}
        />
      )}

      <View style={s.bottom} pointerEvents="box-none">
        <View onLayout={(e) => setBarH(Math.round(e.nativeEvent.layout.height))} pointerEvents="box-none">
        {empty && recent && (
          <Pressable onPress={() => openThread(recent.id)} style={s.recentWrap}>
            <GlassView isInteractive style={s.recent}>
              <SymbolView name={recent.projectId ? 'folder' : 'bubble.left'} size={17} tintColor={C.label} />
              <Text style={s.recentTitle} numberOfLines={1}>
                {recent.title}
              </Text>
              <Text style={s.recentTime}>{relTime(recent.lastActivityAt)}</Text>
            </GlassView>
          </Pressable>
        )}
        {me?.killSwitch.active && (
          <View style={s.kill}>
            <SymbolView name="exclamationmark.octagon.fill" size={14} tintColor={C.red} />
            <Text style={s.killText}>Not-Aus aktiv{me.killSwitch.reason ? `: ${me.killSwitch.reason}` : ''}</Text>
          </View>
        )}
        {selection && (
          <Animated.View entering={FadeInDown.duration(180)} exiting={FadeOut.duration(140)} style={s.askWrap}>
            <Pressable
              onPress={() => {
                haptic.tap();
                composerRef.current?.quote(selection);
                setSelection(null);
              }}>
              <GlassView isInteractive style={s.ask}>
                <SymbolView name="quote.bubble" size={15} tintColor={C.accent} />
                <Text style={s.askText} numberOfLines={1}>
                  Dazu fragen: „{selection.trim().slice(0, 40)}{selection.trim().length > 40 ? '…' : ''}“
                </Text>
              </GlassView>
            </Pressable>
          </Animated.View>
        )}
        {(workers.length > 0 || subs.length > 0) && (
          <Animated.View entering={FadeInDown.duration(180)} exiting={FadeOut.duration(140)} style={s.cardWrap}>
            <GlassView style={s.card}>
              <Pressable
                style={s.cardHead}
                onPress={() => {
                  haptic.select();
                  setCardOpen((o) => !o);
                }}>
                <ActivityIndicator size="small" />
                <Text style={s.cardTitle} numberOfLines={1}>
                  {subsRunning
                    ? `Wartet auf ${subsRunning === 1 ? 'einen Subagent' : `${subsRunning} Subagents`}`
                    : subs.length && !workers.length
                      ? 'Subagents fertig'
                      : workers.length > 1 || group
                        ? 'Warten auf Antworten'
                        : `${workers[0]?.bot.name ?? 'Bot'} arbeitet`}
                </Text>
                {(subs.length > 0 || workers.length > 1) && <Text style={s.cardCount}>{subs.length ? `${subs.length - subsRunning}/${subs.length}` : workers.length}</Text>}
                <SymbolView name={cardOpen ? 'chevron.down' : 'chevron.up'} size={12} tintColor={C.tertiary} weight="semibold" />
              </Pressable>
              {cardOpen &&
                workers.map((w) => (
                  <Pressable
                    key={w.job.id}
                    accessibilityHint="Zeigt das Arbeitsprotokoll"
                    onPress={() => {
                      haptic.tap();
                      if (threadId) router.push({ pathname: '/worklog', params: { thread: threadId, job: w.job.id } });
                    }}
                    style={({ pressed }) => [s.cardRow, pressed && { opacity: 0.6 }]}>
                    <BibuLogo size={20} color={w.bot.color} eyes={w.bot.eyes} shape={w.bot.shape} accessory={w.bot.accessory} mood="busy" />
                    <Text style={s.cardName} numberOfLines={1}>
                      {w.bot.name}
                    </Text>
                    <ShimmerText text={w.text} style={s.cardText} />
                    <Text style={[s.cardState, w.job.status === 'waiting' && { color: C.orange }]}>{w.job.status === 'waiting' ? 'Wartet auf dich' : 'In Arbeit'}</Text>
                  </Pressable>
                ))}
              {cardOpen &&
                subs.map((x) => {
                  const running = x.status === 'running' || x.status === 'waiting' || x.status === 'paused';
                  return (
                    <Pressable key={x.id} onPress={() => openThread(x.id)} style={({ pressed }) => [s.cardRow, pressed && { opacity: 0.6 }]}>
                      <SymbolView name="arrow.triangle.branch" size={15} tintColor={C.secondary} />
                      <Text style={[s.cardName, { flexShrink: 1 }]} numberOfLines={1}>
                        {x.title}
                      </Text>
                      <View style={{ flex: 1 }} />
                      <Text style={s.cardState}>{running ? 'In Arbeit' : x.status === 'error' ? 'Fehler' : 'Fertig'}</Text>
                      {!running && <SymbolView name={x.status === 'error' ? 'exclamationmark.triangle' : 'checkmark.circle.fill'} size={14} tintColor={x.status === 'error' ? C.red : C.tertiary} />}
                    </Pressable>
                  );
                })}
            </GlassView>
          </Animated.View>
        )}
        {group && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={s.mentions}>
            {members.map((b) => (
              <Pressable
                key={b.id}
                onPress={() => {
                  haptic.select();
                  composerRef.current?.insert(`@${b.name} `);
                }}>
                <GlassView isInteractive style={s.mention}>
                  <BotFace bot={b} size={18} />
                  <Text style={s.mentionText}>@{b.name}</Text>
                </GlassView>
              </Pressable>
            ))}
          </ScrollView>
        )}
        {isSub ? (
          <Text style={s.subNote}>Das ist die Arbeit eines Subagents. Er meldet sein Ergebnis an {project?.name ?? 'den Bot'} im Chat zurück.</Text>
        ) : (
        <Composer
          ref={composerRef}
          onSend={send}
          onStop={() => jobAction('cancel')}
          working={working}
          placeholder={working ? 'Nachreichen, während er arbeitet …' : group ? 'An alle, oder @Name' : `Nachricht an ${project?.name ?? 'Bibu'}`}
          mode={mode}
          screenAllowed={!!me?.settings.screenAllowed}
          onMode={setMode}
          models={models}
          provider={provider}
          model={model}
          modelName={modelName}
          onModel={setModel}
        />
        )}
        </View>
        <Animated.View style={spacer} />
      </View>
    </View>
    </SelectionContext>
    </ThreadActionsContext>
  );
}

function greeting(name: string) {
  const h = new Date().getHours();
  const who = name ? `, ${name}` : '';
  if (h >= 5 && h < 11) return `Guten Morgen${who}`;
  if (h >= 11 && h < 17) return `Hallo${who}`;
  if (h >= 17 && h < 23) return `Guten Abend${who}`;
  return `Noch fleißig${who}?`;
}

const s = StyleSheet.create({
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
  },
  topCenter: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  topTitle: { fontSize: 17, fontWeight: '600', color: C.label },
  topSub: { fontSize: 12.5, color: C.secondary },
  mentions: { paddingHorizontal: 12, gap: 8, paddingBottom: 8 },
  subsWrap: { marginHorizontal: 12, marginBottom: 8, gap: 6 },
  subsTitle: { fontSize: 13, fontWeight: '600', color: C.secondary, marginLeft: 4 },
  subChip: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 34, paddingHorizontal: 12, borderRadius: 17, maxWidth: 220 },
  subChipText: { fontSize: 14, fontWeight: '500', color: C.label, flexShrink: 1 },
  subNote: { fontSize: 14, color: C.secondary, textAlign: 'center', marginHorizontal: 24, marginBottom: 12 },
  statusRow: { paddingHorizontal: 12, gap: 8, paddingBottom: 8 },
  cardWrap: { paddingHorizontal: 12, paddingBottom: 8 },
  card: { borderRadius: 20, borderCurve: 'continuous', paddingVertical: 4, overflow: 'hidden' },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 9, height: 40, paddingHorizontal: 14 },
  cardTitle: { flex: 1, fontSize: 15, fontWeight: '600', color: C.label },
  cardCount: { fontSize: 13, color: C.secondary, fontVariant: ['tabular-nums'] },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 34, paddingHorizontal: 14 },
  cardName: { fontSize: 15, fontWeight: '600', color: C.label, maxWidth: '38%' },
  cardText: { flex: 1, fontSize: 15, color: C.secondary },
  cardState: { fontSize: 13, color: C.tertiary },
  statusWrap: { alignSelf: 'flex-start', marginLeft: 12, marginBottom: 8, maxWidth: '88%' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 38, paddingLeft: 8, paddingRight: 14, borderRadius: 19 },
  statusName: { fontSize: 14.5, fontWeight: '700', color: C.label },
  statusText: { fontSize: 14.5, color: C.secondary, flexShrink: 1 },
  mention: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingLeft: 8, paddingRight: 12, borderRadius: 17 },
  mentionText: { fontSize: 14.5, fontWeight: '600', color: C.label },
  recentWrap: { alignSelf: 'flex-start', marginHorizontal: 12, maxWidth: '88%', marginBottom: 4 },
  recent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    height: 50,
    borderRadius: 25,
  },
  recentTitle: { flexShrink: 1, fontSize: 16, fontWeight: '600', color: C.label },
  recentTime: { fontSize: 15, color: C.secondary },
  askWrap: { alignSelf: 'center', marginBottom: 6, maxWidth: '92%' },
  ask: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, height: 40, borderRadius: 20 },
  askText: { flexShrink: 1, fontSize: 14.5, fontWeight: '600', color: C.label },
  root: { flex: 1, backgroundColor: C.background },
  list: { paddingHorizontal: 18, paddingBottom: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 32 },
  logoWrap: { marginBottom: 10 },
  emptyTitle: { fontSize: 30, fontWeight: '600', color: C.label, textAlign: 'center', letterSpacing: -0.4 },
  emptyText: { fontSize: 15, color: C.secondary, textAlign: 'center' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingBottom: 6 },
  kill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 20 },
  killText: { fontSize: 13, color: C.red },
});
