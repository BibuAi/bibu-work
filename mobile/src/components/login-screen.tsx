import { SymbolView, type SFSymbol } from 'expo-symbols';
import * as WebBrowser from 'expo-web-browser';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Keyboard, Pressable, StyleSheet, Text, TextInput, useColorScheme, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  LinearTransition,
  runOnJS,
  SlideInDown,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BibuLogo, type BibuMood } from '@/components/bibu-logo';
import { DEFAULT_SERVER, getServer, normalizeServer } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { haptic } from '@/lib/haptics';

// Sign in like the big chat apps: what BibuWork can do types itself out in large letters, with
// Bibu as the cursor, and a sheet at the bottom offers the ways in. Passkeys run on the web page
// in an Apple web authentication session (a sideloaded app cannot use them natively); the page
// hands back a one-time code. E-mail and password stay available in the sheet.

const PHRASES = ['Flüge vergleichen', 'Mails sortieren', 'Ideen sammeln', 'Recherchieren', 'Dokumente schreiben', 'Termine planen', 'Code bauen', 'Rechnungen prüfen'];

function useTyping() {
  const [text, setText] = useState('');
  useEffect(() => {
    let alive = true;
    let i = 0;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    void (async () => {
      await sleep(500);
      while (alive) {
        const word = PHRASES[i % PHRASES.length]!;
        for (let n = 1; n <= word.length && alive; n++) {
          setText(word.slice(0, n));
          await sleep(55 + Math.random() * 45);
        }
        await sleep(1700);
        for (let n = word.length - 1; n >= 0 && alive; n--) {
          setText(word.slice(0, n));
          await sleep(24);
        }
        await sleep(260);
        i++;
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  return text;
}

function SheetButton({ icon, label, onPress, primary, busy }: { icon?: SFSymbol; label: string; onPress: () => void; primary?: boolean; busy?: boolean }) {
  const dark = useColorScheme() === 'dark';
  const scale = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const bg = primary ? (dark ? '#FFFFFF' : '#16141D') : dark ? '#2C2C2E' : '#ECECF0';
  const fg = primary ? (dark ? '#000000' : '#FFFFFF') : dark ? '#FFFFFF' : '#16141D';
  return (
    <Animated.View style={anim}>
      <Pressable
        onPress={onPress}
        disabled={busy}
        onPressIn={() => (scale.value = withSpring(0.97, { damping: 15, stiffness: 400 }))}
        onPressOut={() => (scale.value = withSpring(1, { damping: 12, stiffness: 300 }))}>
        <View style={[s.button, { backgroundColor: bg }]}>
          {busy ? (
            <ActivityIndicator color={fg} />
          ) : (
            <>
              {icon && <SymbolView name={icon} size={19} tintColor={fg} weight="semibold" />}
              <Text style={[s.buttonText, { color: fg }]}>{label}</Text>
            </>
          )}
        </View>
      </Pressable>
    </Animated.View>
  );
}

function Field({ inputRef, ...props }: React.ComponentProps<typeof TextInput> & { inputRef?: React.Ref<React.ComponentRef<typeof TextInput>> }) {
  const dark = useColorScheme() === 'dark';
  return (
    <TextInput
      ref={inputRef}
      placeholderTextColor={dark ? '#8E8E93' : '#8A8896'}
      style={[s.input, { backgroundColor: dark ? '#2C2C2E' : '#F2F2F6', color: dark ? '#FFFFFF' : '#16141D' }]}
      {...props}
    />
  );
}

export function LoginScreen() {
  const { signIn, signInWithCode } = useAuth();
  const dark = useColorScheme() === 'dark';
  const insets = useSafeAreaInsets();
  const keyboard = useAnimatedKeyboard();
  const typed = useTyping();
  const [server, setServer] = useState(getServer() || DEFAULT_SERVER);
  const [mode, setMode] = useState<'start' | 'email'>('start');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'passkey' | 'email' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [passwordFocus, setPasswordFocus] = useState(false);
  const [done, setDone] = useState(false);
  const [sad, setSad] = useState(false);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const shake = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));
  // The sheet rides on top of the keyboard.
  const lift = useAnimatedStyle(() => ({ transform: [{ translateY: -Math.max(0, keyboard.height.value - insets.bottom) }] }));

  // Swiping the sheet down puts the keyboard away, like a tap next to it.
  const swipeDown = usePanGesture({
    activeOffsetY: 10,
    failOffsetX: [-24, 24],
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY > 20 || e.velocityY > 300) runOnJS(Keyboard.dismiss)();
    },
  });

  const mood: BibuMood = done ? 'success' : sad ? 'error' : busy ? 'busy' : passwordFocus ? 'password' : 'idle';
  const ink = dark ? '#FFFFFF' : '#16141D';
  const muted = dark ? '#8E8E93' : '#7D7B8A';

  const fail = (msg: string) => {
    setError(msg);
    setSad(true);
    setTimeout(() => setSad(false), 1400);
    haptic.error();
    shake.value = withSequence(
      withTiming(-10, { duration: 50 }),
      withTiming(10, { duration: 70 }),
      withTiming(-6, { duration: 60 }),
      withTiming(6, { duration: 60 }),
      withTiming(0, { duration: 50 }),
    );
  };

  const cheer = async () => {
    setDone(true);
    haptic.success();
    await new Promise((r) => setTimeout(r, 700));
  };

  const passkey = async () => {
    if (busy) return;
    haptic.tap();
    setError(null);
    const base = normalizeServer(server);
    setBusy('passkey');
    try {
      const res = await WebBrowser.openAuthSessionAsync(`${base}/login?app=1`, 'bibuwork://auth');
      if (res.type !== 'success') return;
      const code = /[?&]code=([^&#]+)/.exec(res.url)?.[1];
      if (!code) return fail('Die Anmeldung kam ohne Code zurück. Bitte noch einmal versuchen.');
      await signInWithCode(base, decodeURIComponent(code), cheer);
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const submit = async () => {
    if (busy) return;
    if (!email.trim() || !password) return fail('Bitte E-Mail und Passwort eingeben.');
    setBusy('email');
    setError(null);
    haptic.tap();
    try {
      await signIn(server, email, password, cheer);
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const changeServer = () => {
    haptic.select();
    Alert.prompt('Server', 'Adresse deines BibuWork', (v) => v?.trim() && setServer(v.trim()), 'plain-text', server, 'url');
  };

  return (
    <View style={[s.root, { backgroundColor: dark ? '#000000' : '#FFFFFF' }]}>
      <Pressable style={[s.hero, { paddingTop: insets.top }]} onPress={Keyboard.dismiss} accessible={false}>
        <Animated.View entering={FadeIn.duration(500)} style={s.line}>
          <Text style={[s.typed, { color: ink }]} numberOfLines={1} adjustsFontSizeToFit>
            {typed}
          </Text>
          <View style={s.cursor}>
            <BibuLogo size={34} mood={mood} />
          </View>
        </Animated.View>
      </Pressable>

      <GestureDetector gesture={swipeDown}>
      <Animated.View
        // Calm, non-springy motion: a spring here overshoots and makes the sheet bounce.
        entering={SlideInDown.duration(480).easing(Easing.out(Easing.cubic)).delay(120)}
        layout={LinearTransition.duration(280).easing(Easing.out(Easing.cubic))}
        style={[s.sheet, { backgroundColor: dark ? '#1C1C1E' : '#F7F7F9', paddingBottom: insets.bottom + 14 }, lift]}>
        {mode === 'start' ? (
          <Animated.View key="start" entering={FadeIn.duration(220)} exiting={FadeOut.duration(120)} style={s.stack}>
            <SheetButton primary icon="person.badge.key.fill" label="Mit Passkey anmelden" onPress={passkey} busy={busy === 'passkey'} />
            <SheetButton
              icon="envelope.fill"
              label="Mit E-Mail anmelden"
              onPress={() => {
                haptic.select();
                setError(null);
                setMode('email');
              }}
            />
          </Animated.View>
        ) : (
          <Animated.View key="email" entering={FadeInDown.duration(260)} exiting={FadeOut.duration(120)} style={[s.stack, shakeStyle]}>
            <Field
              value={email}
              onChangeText={setEmail}
              placeholder="E-Mail"
              keyboardType="email-address"
              textContentType="username"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
              autoFocus
              onSubmitEditing={() => passwordRef.current?.focus()}
            />
            <Field
              inputRef={passwordRef}
              value={password}
              onChangeText={setPassword}
              placeholder="Passwort"
              secureTextEntry
              textContentType="password"
              autoComplete="current-password"
              returnKeyType="go"
              onFocus={() => setPasswordFocus(true)}
              onBlur={() => setPasswordFocus(false)}
              onSubmitEditing={submit}
            />
            <SheetButton primary label="Anmelden" onPress={submit} busy={busy === 'email'} />
            <Pressable
              hitSlop={8}
              onPress={() => {
                haptic.select();
                setError(null);
                setMode('start');
              }}>
              <Text style={[s.back, { color: muted }]}>Zurück</Text>
            </Pressable>
          </Animated.View>
        )}

        {error && (
          <Animated.View entering={FadeInDown.duration(200)} exiting={FadeOut.duration(150)} style={s.error}>
            <SymbolView name="exclamationmark.circle.fill" size={15} tintColor="#FF453A" />
            <Text style={s.errorText}>{error}</Text>
          </Animated.View>
        )}

        <Pressable hitSlop={8} onPress={changeServer} style={s.server}>
          <SymbolView name="server.rack" size={12} tintColor={muted} />
          <Text style={[s.serverText, { color: muted }]} numberOfLines={1}>
            {server.replace(/^https?:\/\//, '')}
          </Text>
          <Text style={s.serverChange}>ändern</Text>
        </Pressable>
      </Animated.View>
      </GestureDetector>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', maxWidth: '100%', minHeight: 60 },
  typed: { fontSize: 38, fontWeight: '800', letterSpacing: -1, flexShrink: 1 },
  cursor: { marginLeft: 6, marginTop: 4 },
  sheet: { borderTopLeftRadius: 34, borderTopRightRadius: 34, borderCurve: 'continuous', paddingTop: 26, paddingHorizontal: 22, gap: 14 },
  stack: { gap: 12 },
  button: { height: 58, borderRadius: 18, borderCurve: 'continuous', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  buttonText: { fontSize: 18, fontWeight: '600' },
  input: { height: 56, borderRadius: 16, borderCurve: 'continuous', paddingHorizontal: 18, fontSize: 17 },
  back: { textAlign: 'center', fontSize: 15, fontWeight: '500', paddingVertical: 4 },
  error: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  errorText: { flexShrink: 1, fontSize: 14, color: '#FF453A' },
  server: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingTop: 2 },
  serverText: { fontSize: 13, flexShrink: 1 },
  serverChange: { fontSize: 13, color: '#0A84FF', fontWeight: '600' },
});
