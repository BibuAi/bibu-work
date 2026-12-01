import * as Clipboard from 'expo-clipboard';
import { Link } from 'expo-router';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { createContext, use, useState, type ReactElement } from 'react';
import { ActionSheetIOS, Pressable, Share, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { haptic } from '@/lib/haptics';
import { REACTIONS } from '@/lib/types';
import { C } from '@/lib/theme';

/** What a chat offers to its messages: edit, resend, retry, ask about text, branch into a new chat. */
export type ThreadActions = {
  ask: (text: string) => void;
  edit: (text: string) => void;
  resend: (text: string) => void;
  retry: (() => void) | null;
  branch: (text: string) => void;
  /** Adds or removes your reaction on a message. */
  react: (messageId: string, emoji: string) => void;
  /** Opens the work log of one answer. */
  workLog: (jobId: string) => void;
};

export const ThreadActionsContext = createContext<ThreadActions | null>(null);
export const useThreadActions = () => use(ThreadActionsContext);

export async function copy(text: string) {
  await Clipboard.setStringAsync(text);
  haptic.success();
}

/**
 * Native iOS context menu (long press, with the lifted preview) around any pressable element.
 * Uses expo-router's Link only for its menu; the tap itself does nothing.
 */
export function NativeMenu({
  title,
  items,
  children,
}: {
  title?: string;
  items: { label: string; icon: SFSymbol; run: () => void; destructive?: boolean }[];
  children: ReactElement;
}) {
  return (
    <Link href="/" asChild onPress={(e) => e.preventDefault()}>
      <Link.Trigger>{children}</Link.Trigger>
      <Link.Menu title={title}>
        {items.map((i) => (
          <Link.MenuAction key={i.label} icon={i.icon} destructive={i.destructive} onPress={i.run}>
            {i.label}
          </Link.MenuAction>
        ))}
      </Link.Menu>
    </Link>
  );
}

function IconButton({ icon, label, onPress }: { icon: SFSymbol; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [s.btn, pressed && { backgroundColor: C.fill }]}>
      <SymbolView name={icon} size={16} tintColor={C.secondary} weight="medium" />
    </Pressable>
  );
}

/** Row under a finished answer: copy, regenerate (last answer only), new chat from here, share. */
export function AnswerActions({
  text,
  isLast,
  reactTo = null,
  myReaction = null,
  jobId = null,
}: {
  text: string;
  isLast: boolean;
  /** The message a reaction goes to (the Bot's last message of this answer). */
  reactTo?: string | null;
  myReaction?: string | null;
  jobId?: string | null;
}) {
  const actions = useThreadActions();
  const [copied, setCopied] = useState(false);
  return (
    <Animated.View entering={FadeIn.duration(220)} style={s.row}>
      {reactTo && actions && (
        <IconButton
          icon={myReaction ? 'face.smiling.inverse' : 'face.smiling'}
          label="Reagieren"
          onPress={() => {
            haptic.tap();
            ActionSheetIOS.showActionSheetWithOptions({ title: 'Reagieren', options: [...REACTIONS, 'Abbrechen'], cancelButtonIndex: REACTIONS.length }, (i) => {
              const e = REACTIONS[i];
              if (e) actions.react(reactTo, e);
            });
          }}
        />
      )}
      {jobId && actions && (
        <IconButton
          icon="list.bullet.rectangle"
          label="Arbeitsprotokoll"
          onPress={() => {
            haptic.tap();
            actions.workLog(jobId);
          }}
        />
      )}
      {!!text && <IconButton
        icon={copied ? 'checkmark' : 'doc.on.doc'}
        label="Kopieren"
        onPress={async () => {
          await copy(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      />}
      {isLast && actions?.retry && (
        <IconButton
          icon="arrow.clockwise"
          label="Neu generieren"
          onPress={() => {
            haptic.tap();
            actions.retry?.();
          }}
        />
      )}
      {actions && (
        <IconButton
          icon="arrow.triangle.branch"
          label="Neuer Chat von hier"
          onPress={() => {
            haptic.tap();
            actions.branch(text);
          }}
        />
      )}
      {!!text && <IconButton
        icon="square.and.arrow.up"
        label="Teilen"
        onPress={() => {
          haptic.tap();
          Share.share({ message: text });
        }}
      />}
      <View style={{ flex: 1 }} />
    </Animated.View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: -8 },
  btn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
});
