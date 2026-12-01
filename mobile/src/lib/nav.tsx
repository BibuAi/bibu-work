import { router } from 'expo-router';
import { createContext, use, useCallback, useMemo, useState, type ReactNode } from 'react';
import { Keyboard } from 'react-native';
import { useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';

import { haptic } from './haptics';

// Chat-app style navigation: the start screen shows one chat at a time, a sidebar slides in from
// the left. Other pages (projects, notifications, account, search) are pushed on top of it.

type Current = { id: string | null; projectId?: string; draft?: string; kind?: 'thread' | 'quick'; nonce: number };

// drawer: 1 = sidebar open (left), 0 = chat, -1 = workspace panel open (right).
type NavState = {
  current: Current;
  drawer: SharedValue<number>;
  openDrawer: () => void;
  /** Opens the workspace panel on the right (files, terminal, browser, checkpoints). */
  openPanel: () => void;
  closeDrawer: () => void;
  openThread: (id: string) => void;
  /** Opens a fresh chat, optionally with a Bot, text already in the bar, or as a quick chat. */
  newChat: (projectId?: string, draft?: string, kind?: 'thread' | 'quick') => void;
  /** Called by the chat once a new thread was created, so the selection follows it. */
  adopt: (id: string) => void;
};

const NavContext = createContext<NavState | null>(null);

export const SPRING = { damping: 26, stiffness: 260, mass: 0.9 };

function backToChat() {
  if (router.canDismiss()) router.dismissAll();
}

export function NavProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<Current>({ id: null, nonce: 0 });
  const drawer = useSharedValue(0);

  const openDrawer = useCallback(() => {
    Keyboard.dismiss();
    drawer.value = withSpring(1, SPRING);
  }, [drawer]);

  const openPanel = useCallback(() => {
    Keyboard.dismiss();
    drawer.value = withSpring(-1, SPRING);
  }, [drawer]);

  const closeDrawer = useCallback(() => {
    drawer.value = withSpring(0, SPRING);
  }, [drawer]);

  const openThread = useCallback(
    (id: string) => {
      haptic.tap();
      setCurrent((c) => (c.id === id ? c : { id, nonce: c.nonce + 1 }));
      backToChat();
      closeDrawer();
    },
    [closeDrawer],
  );

  const newChat = useCallback(
    (projectId?: string, draft?: string, kind?: 'thread' | 'quick') => {
      haptic.tap();
      setCurrent((c) => ({ id: null, projectId, draft, kind, nonce: c.nonce + 1 }));
      backToChat();
      closeDrawer();
    },
    [closeDrawer],
  );

  const adopt = useCallback((id: string) => setCurrent((c) => ({ ...c, id })), []);

  const value = useMemo(
    () => ({ current, drawer, openDrawer, openPanel, closeDrawer, openThread, newChat, adopt }),
    [current, drawer, openDrawer, openPanel, closeDrawer, openThread, newChat, adopt],
  );
  return <NavContext value={value}>{children}</NavContext>;
}

export function useNav() {
  const ctx = use(NavContext);
  if (!ctx) throw new Error('NavProvider fehlt');
  return ctx;
}
