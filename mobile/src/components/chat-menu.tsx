import { Link } from 'expo-router';
import type { ReactElement } from 'react';
import { Alert } from 'react-native';

import { api } from '@/lib/api';
import { useData } from '@/lib/data';
import { haptic } from '@/lib/haptics';
import type { ThreadDTO } from '@/lib/types';

/**
 * Wraps a chat row: a tap opens the chat, a long press shows the native iOS context menu
 * (pin, rename, move to project, delete) with the lifted-row preview.
 * Uses expo-router's Link only for its native menu; the tap is handled here and never navigates.
 */
export function ChatMenu({
  thread,
  onOpen,
  onRemoved,
  children,
}: {
  thread: ThreadDTO;
  onOpen: () => void;
  onRemoved?: () => void;
  children: ReactElement;
}) {
  const { bots, upsertThread, removeThread } = useData();
  const dm = thread.kind === 'dm';

  const patch = async (body: Partial<ThreadDTO>) => {
    try {
      upsertThread(await api<ThreadDTO>(`/threads/${thread.id}`, { method: 'PATCH', body }));
      haptic.success();
    } catch (e) {
      haptic.error();
      Alert.alert('Fehler', e instanceof Error ? e.message : String(e));
    }
  };

  const rename = () =>
    Alert.prompt('Umbenennen', undefined, (v) => v?.trim() && patch({ title: v.trim() }), 'plain-text', thread.title);

  const remove = () => {
    haptic.firm();
    Alert.alert(dm ? 'Verlauf löschen?' : 'Chat löschen?', dm ? 'Der private Chat wird geleert. Memory und Dateien des Bots bleiben.' : `„${thread.title}“ und sein Verlauf werden gelöscht.`, [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Löschen',
        style: 'destructive',
        onPress: async () => {
          await api(`/threads/${thread.id}`, { method: 'DELETE' }).catch(() => {});
          removeThread(thread.id);
          haptic.success();
          onRemoved?.();
        },
      },
    ]);
  };

  return (
    <Link
      href="/"
      asChild
      onPress={(e) => {
        e.preventDefault();
        onOpen();
      }}>
      <Link.Trigger>{children}</Link.Trigger>
      <Link.Menu title={thread.title}>
        {thread.kind === 'quick' ? (
          <Link.MenuAction icon="checkmark" onPress={() => patch({ kind: 'thread' })}>
            Als Thread behalten
          </Link.MenuAction>
        ) : null}
        {!dm ? (
          <Link.MenuAction icon={thread.pinned ? 'pin.slash' : 'pin'} onPress={() => patch({ pinned: !thread.pinned })}>
            {thread.pinned ? 'Loslösen' : 'Anheften'}
          </Link.MenuAction>
        ) : null}
        {!dm ? (
          <Link.MenuAction icon="pencil" onPress={rename}>
            {thread.kind === 'thread' ? 'Thema ändern' : 'Umbenennen'}
          </Link.MenuAction>
        ) : null}
        {!dm && thread.botIds.length <= 1 && bots.length > 1 ? (
          <Link.Menu title="Bot wechseln" icon="person.crop.circle">
            {bots.map((b) => (
              <Link.MenuAction key={b.id} isOn={thread.projectId === b.id} onPress={() => patch({ projectId: b.id })}>
                {b.name}
              </Link.MenuAction>
            ))}
          </Link.Menu>
        ) : null}
        <Link.MenuAction icon="trash" destructive onPress={remove}>
          {dm ? 'Verlauf löschen' : 'Löschen'}
        </Link.MenuAction>
      </Link.Menu>
    </Link>
  );
}
