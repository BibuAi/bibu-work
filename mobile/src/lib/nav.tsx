import { router } from 'expo-router';
import { createContext, use, useCallback, useMemo, useState, type ReactNode } from 'react';
import { Keyboard } from 'react-native';
import { useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';

import { haptic } from './haptics';

// Chat-app style navigation: the start screen shows one chat at a time, a sidebar slides in from
// the left. Other pages (projects, notifications, account, search) are pushed on top of it.

type Current = { id: string | null; projectId?: string; nonce: number };

type NavState = {
  current: Current;
  drawer: SharedValue<number>;
  openDrawer: () => void;
  closeDrawer: () => void;
  openThread: (id: string) => void;
  newChat: (projectId?: string) => void;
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
    (projectId?: string) => {
      haptic.tap();
      setCurrent((c) => ({ id: null, projectId, nonce: c.nonce + 1 }));
      backToChat();
      closeDrawer();
    },
    [closeDrawer],
  );

  const adopt = useCallback((id: string) => setCurrent((c) => ({ ...c, id })), []);

  const value = useMemo(
    () => ({ current, drawer, openDrawer, closeDrawer, openThread, newChat, adopt }),
    [current, drawer, openDrawer, closeDrawer, openThread, newChat, adopt],
  );
  return <NavContext value={value}>{children}</NavContext>;
}

export function useNav() {
  const ctx = use(NavContext);
  if (!ctx) throw new Error('NavProvider fehlt');
  return ctx;
}
