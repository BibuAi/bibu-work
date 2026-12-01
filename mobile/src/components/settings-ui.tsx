import {
  Button,
  HStack,
  Image,
  LabeledContent,
  SecureField,
  Spacer,
  Text,
  TextField,
  useNativeState,
} from '@expo/ui/swift-ui';
import {
  autocorrectionDisabled,
  buttonStyle,
  controlSize,
  disabled,
  font,
  foregroundStyle,
  frame,
  keyboardType,
  lineLimit,
  multilineTextAlignment,
  textInputAutocapitalization,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import type { SFSymbol } from 'expo-symbols';
import { router, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';

import { ApiError } from '@/lib/api';
import { haptic } from '@/lib/haptics';

// Building blocks for the settings pages: native iOS Settings look (SwiftUI Form), same as
// the main settings screen.

export const ACCENT = '#0A84FF';

export function errorText(e: unknown) {
  if (e instanceof ApiError) return e.message;
  return e instanceof Error ? e.message : String(e);
}

/** Runs a server change with haptics; shows the error instead of failing silently. */
export function useRun() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await fn();
      haptic.success();
      if (done) Alert.alert(done);
      return true;
    } catch (e) {
      haptic.error();
      Alert.alert('Hat nicht geklappt', errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, run };
}

/** Loads data for a page; `reload` refetches. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const reload = useCallback(async () => {
    try {
      setData(await fnRef.current());
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { data, setData, error, reload };
}

/** A row that opens another settings page, like in the iOS Settings app. */
export function NavRow({
  icon,
  color = ACCENT,
  title,
  value,
  href,
  onPress,
}: {
  icon: SFSymbol;
  color?: string;
  title: string;
  value?: string;
  href?: Href;
  onPress?: () => void;
}) {
  return (
    <Button
      onPress={() => {
        haptic.tap();
        if (onPress) onPress();
        else if (href) router.push(href);
      }}>
      <HStack spacing={12}>
        <Image systemName={icon} color={color} size={18} modifiers={[frame({ width: 26 })]} />
        <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'primary' })]}>{title}</Text>
        <Spacer />
        {value ? (
          <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' }), lineLimit(1)]}>{value}</Text>
        ) : null}
        <Image systemName="chevron.right" size={13} color="#8E8E93" />
      </HStack>
    </Button>
  );
}

/** Read-only value row. */
export function Value({ label, value }: { label: string; value: string }) {
  return (
    <LabeledContent label={label}>
      <Text modifiers={[lineLimit(2), multilineTextAlignment('trailing')]}>{value}</Text>
    </LabeledContent>
  );
}

/**
 * Text input that saves when you leave the field (like the web settings) or, with `onChange`,
 * reports every change. `secure` hides the text.
 */
export function Field({
  value,
  placeholder,
  secure,
  multiline,
  numeric,
  url,
  onCommit,
  onChange,
}: {
  value: string;
  placeholder?: string;
  secure?: boolean;
  multiline?: boolean;
  numeric?: boolean;
  url?: boolean;
  onCommit?: (v: string) => void;
  onChange?: (v: string) => void;
}) {
  const state = useNativeState(value);
  const current = useRef(value);
  const committed = useRef(value);
  useEffect(() => {
    // Value changed from outside (reload): show it unless the user is typing something else.
    if (value !== committed.current && current.current === committed.current) {
      state.set(value);
      current.current = value;
    }
    committed.current = value;
  }, [value, state]);
  const onText = (t: string) => {
    current.current = t;
    onChange?.(t);
  };
  const onFocus = (focused: boolean) => {
    if (!focused && onCommit && current.current !== committed.current) {
      committed.current = current.current;
      onCommit(current.current);
    }
  };
  const mods = [
    autocorrectionDisabled(),
    textInputAutocapitalization(url || secure || numeric ? 'never' : 'sentences'),
    ...(numeric ? [keyboardType('decimal-pad')] : url ? [keyboardType('url')] : []),
  ];
  if (secure)
    return <SecureField text={state} placeholder={placeholder} onTextChange={onText} onFocusChange={onFocus} modifiers={mods} />;
  return (
    <TextField
      text={state}
      placeholder={placeholder}
      onTextChange={onText}
      onFocusChange={onFocus}
      axis={multiline ? 'vertical' : 'horizontal'}
      modifiers={[...mods, ...(multiline ? [lineLimit({ min: 3, max: 10 })] : [])]}
    />
  );
}

/** Big blue button at the end of a form. */
export function PrimaryButton({ label, onPress, busy, danger }: { label: string; onPress: () => void; busy?: boolean; danger?: boolean }) {
  return (
    <Button
      label={busy ? 'Einen Moment …' : label}
      onPress={onPress}
      modifiers={[
        buttonStyle('borderedProminent'),
        controlSize('large'),
        tint(danger ? '#FF453A' : ACCENT),
        frame({ maxWidth: 10000 }),
        ...(busy ? [disabled()] : []),
      ]}
    />
  );
}

export function Footer({ children }: { children: string }) {
  return <Text modifiers={[font({ size: 13 })]}>{children}</Text>;
}

export function confirm(title: string, message: string, action: string, run: () => void) {
  haptic.warning();
  Alert.alert(title, message, [
    { text: 'Abbrechen', style: 'cancel' },
    { text: action, style: 'destructive', onPress: run },
  ]);
}
