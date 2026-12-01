import { GlassView } from 'expo-glass-effect';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  LinearTransition,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  ZoomIn,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BibuLogo, type BibuMood } from '@/components/bibu-logo';
import { DEFAULT_SERVER, getServer } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { haptic } from '@/lib/haptics';
import { C } from '@/lib/theme';

function greeting() {
  const h = new Date().getHours();
  if (h >= 5 && h < 11) return 'Guten Morgen';
  if (h >= 11 && h < 17) return 'Hallo';
  if (h >= 17 && h < 23) return 'Guten Abend';
  return 'Noch wach?';
}

function Field({
  icon,
  inputRef,
  last,
  ...props
}: React.ComponentProps<typeof TextInput> & {
  icon: SFSymbol;
  inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
  last?: boolean;
}) {
  return (
    <View style={s.field}>
      <SymbolView name={icon} size={17} tintColor={C.secondary} />
      <View style={[s.fieldMain, !last && s.divider]}>
        <TextInput ref={inputRef} placeholderTextColor={C.tertiary} style={s.input} {...props} />
      </View>
    </View>
  );
}

export function LoginScreen() {
  const { signIn } = useAuth();
  const insets = useSafeAreaInsets();
  const keyboard = useAnimatedKeyboard();
  const [server, setServer] = useState(getServer() || DEFAULT_SERVER);
  const [editServer, setEditServer] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [passwordFocus, setPasswordFocus] = useState(false);
  const [failedAt, setFailedAt] = useState(0);
  const [done, setDone] = useState(false);
  const [sad, setSad] = useState(false);
  useEffect(() => {
    if (!failedAt) return;
    setSad(true);
    const t = setTimeout(() => setSad(false), 1400);
    return () => clearTimeout(t);
  }, [failedAt]);
  const mood: BibuMood = done ? 'success' : sad ? 'error' : busy ? 'busy' : passwordFocus ? 'password' : 'idle';

  const shake = useSharedValue(0);
  const press = useSharedValue(1);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));
  const pressStyle = useAnimatedStyle(() => ({ transform: [{ scale: press.value }] }));
  // Lift the content a little when the keyboard opens, so the button stays visible.
  const lift = useAnimatedStyle(() => ({ transform: [{ translateY: -Math.min(keyboard.height.value * 0.45, 170) }] }));

  const fail = (msg: string) => {
    setError(msg);
    setFailedAt(Date.now());
    haptic.error();
    shake.value = withSequence(
      withTiming(-12, { duration: 50 }),
      withTiming(12, { duration: 70 }),
      withTiming(-8, { duration: 60 }),
      withTiming(8, { duration: 60 }),
      withTiming(0, { duration: 50 }),
    );
  };

  const submit = async () => {
    if (busy) return;
    if (!email.trim() || !password) return fail('Bitte E-Mail und Passwort eingeben.');
    setBusy(true);
    setError(null);
    haptic.tap();
    try {
      // Bibu cheers briefly before the app opens.
      await signIn(server, email, password, async () => {
        setDone(true);
        haptic.success();
        await new Promise((r) => setTimeout(r, 700));
      });
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={{ backgroundColor: C.background }}
      contentContainerStyle={[s.root, { paddingTop: insets.top + 56, paddingBottom: insets.bottom + 24 }]}
      keyboardShouldPersistTaps="handled"
      scrollEnabled={false}>
      <Animated.View style={[s.inner, lift]}>
        <Animated.View entering={ZoomIn.springify().damping(12).delay(80)} style={s.logo}>
          <BibuLogo size={112} mood={mood} shadow />
        </Animated.View>

        <Animated.Text entering={FadeInDown.delay(220).duration(420)} style={s.title}>
          {greeting()}
        </Animated.Text>
        <Animated.Text entering={FadeInDown.delay(300).duration(420)} style={s.subtitle}>
          Melde dich bei deinem Bibu an
        </Animated.Text>

        <Animated.View entering={FadeInDown.delay(400).duration(460)} layout={LinearTransition.duration(240)} style={[{ width: '100%' }, shakeStyle]}>
          <GlassView style={s.card}>
            {editServer && (
              <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(120)}>
                <Field
                  icon="server.rack"
                  value={server}
                  onChangeText={setServer}
                  placeholder={DEFAULT_SERVER}
                  keyboardType="url"
                  textContentType="URL"
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="next"
                />
              </Animated.View>
            )}
            <Field
              icon="envelope"
              value={email}
              onChangeText={setEmail}
              placeholder="E-Mail"
              keyboardType="email-address"
              textContentType="username"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
            />
            <Field
              icon="lock"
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
              last
            />
          </GlassView>
        </Animated.View>

        {error && (
          <Animated.View entering={FadeInDown.duration(220)} exiting={FadeOut.duration(150)} style={s.error}>
            <SymbolView name="exclamationmark.circle.fill" size={15} tintColor={C.red} />
            <Text style={s.errorText}>{error}</Text>
          </Animated.View>
        )}

        <Animated.View entering={FadeInDown.delay(520).duration(460)} style={[{ width: '100%' }, pressStyle]}>
          <Pressable
            onPress={submit}
            onPressIn={() => (press.value = withSpring(0.96, { damping: 15, stiffness: 400 }))}
            onPressOut={() => (press.value = withSpring(1, { damping: 12, stiffness: 300 }))}
            disabled={busy}
            style={s.button}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.buttonText}>Anmelden</Text>}
          </Pressable>
        </Animated.View>

        <Animated.View entering={FadeIn.delay(700).duration(400)}>
          <Pressable
            hitSlop={10}
            onPress={() => {
              haptic.select();
              setEditServer((v) => !v);
            }}
            style={s.serverLink}>
            <SymbolView name="server.rack" size={12} tintColor={C.tertiary} />
            <Text style={s.serverText} numberOfLines={1}>
              {editServer ? 'Fertig' : server.replace(/^https?:\/\//, '')}
            </Text>
            {!editServer && <Text style={s.serverChange}>ändern</Text>}
          </Pressable>
        </Animated.View>
      </Animated.View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  root: { flexGrow: 1, paddingHorizontal: 24 },
  inner: { alignItems: 'center', gap: 14 },
  logo: { marginBottom: 14 },
  title: { fontSize: 32, fontWeight: '700', color: C.label, letterSpacing: -0.5 },
  subtitle: { fontSize: 16, color: C.secondary, marginTop: -6, marginBottom: 18 },
  card: { borderRadius: 26, borderCurve: 'continuous', overflow: 'hidden' },
  field: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 18 },
  fieldMain: { flex: 1, paddingRight: 18 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.separator },
  input: { fontSize: 17, color: C.label, paddingVertical: 17 },
  error: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8 },
  errorText: { flexShrink: 1, fontSize: 14, color: C.red },
  button: {
    height: 56,
    borderRadius: 28,
    backgroundColor: C.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '700' },
  serverLink: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6, maxWidth: 300 },
  serverText: { fontSize: 13, color: C.tertiary, flexShrink: 1 },
  serverChange: { fontSize: 13, color: C.accent, fontWeight: '600' },
});
