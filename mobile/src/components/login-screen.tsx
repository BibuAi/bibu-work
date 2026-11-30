import {
  Button,
  Form,
  Host,
  SecureField,
  Section,
  Text as SText,
  TextField,
  useNativeState,
} from '@expo/ui/swift-ui';
import {
  autocorrectionDisabled,
  buttonStyle,
  controlSize,
  frame,
  keyboardType,
  listRowBackground,
  submitLabel,
  textContentType,
  textInputAutocapitalization,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DEFAULT_SERVER, getServer } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { C } from '@/lib/theme';

export function LoginScreen() {
  const { signIn } = useAuth();
  const insets = useSafeAreaInsets();
  const initialServer = getServer() || DEFAULT_SERVER;
  const serverState = useNativeState(initialServer);
  const [server, setServer] = useState(initialServer);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy) return;
    if (!email || !password) return setError('E-Mail und Passwort eingeben.');
    setBusy(true);
    setError(null);
    try {
      await signIn(server, email, password);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[s.root, { paddingTop: insets.top + 40 }]}>
      <View style={s.hero}>
        <View style={s.logo}>
          <Text style={s.logoText}>BW</Text>
        </View>
        <Text style={s.title}>BibuWork</Text>
        <Text style={s.subtitle}>Melde dich bei deinem Server an</Text>
      </View>
      <Host style={{ flex: 1 }}>
        <Form>
          <Section title="Server" footer={<SText>{'Die Adresse, unter der BibuWork im Browser läuft.'}</SText>}>
            <TextField
              text={serverState}
              placeholder={DEFAULT_SERVER}
              onTextChange={setServer}
              modifiers={[
                keyboardType('url'),
                textContentType('URL'),
                textInputAutocapitalization('never'),
                autocorrectionDisabled(),
              ]}
            />
          </Section>
          <Section title="Konto">
            <TextField
              placeholder="E-Mail"
              onTextChange={setEmail}
              modifiers={[
                keyboardType('email-address'),
                textContentType('username'),
                textInputAutocapitalization('never'),
                autocorrectionDisabled(),
                submitLabel('next'),
              ]}
            />
            <SecureField
              placeholder="Passwort"
              onTextChange={setPassword}
              modifiers={[textContentType('password'), submitLabel('go')]}
            />
          </Section>
          {error && (
            <Section>
              <SText modifiers={[tint('#FF453A')]}>{error}</SText>
            </Section>
          )}
          <Section modifiers={[listRowBackground('#00000000')]}>
            <Button
              label={busy ? 'Melde an …' : 'Anmelden'}
              onPress={submit}
              modifiers={[
                buttonStyle('glassProminent'),
                controlSize('large'),
                tint('#0A84FF'),
                frame({ maxWidth: 10000 }),
              ]}
            />
          </Section>
        </Form>
      </Host>
      {busy && <ActivityIndicator style={s.spinner} />}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.grouped },
  hero: { alignItems: 'center', gap: 6, marginBottom: 8 },
  logo: {
    width: 76,
    height: 76,
    borderRadius: 20,
    borderCurve: 'continuous',
    backgroundColor: C.brand,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  logoText: { color: '#fff', fontSize: 30, fontWeight: '700' },
  title: { fontSize: 30, fontWeight: '700', color: C.label },
  subtitle: { fontSize: 15, color: C.secondary },
  spinner: { position: 'absolute', alignSelf: 'center', bottom: 60 },
});
