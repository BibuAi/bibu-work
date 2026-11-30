import {
  Button,
  Form,
  Gauge,
  Host,
  LabeledContent,
  Picker,
  Section,
  Text,
} from '@expo/ui/swift-ui';
import { foregroundStyle, gaugeStyle, pickerStyle, tag, tint } from '@expo/ui/swift-ui/modifiers';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Alert } from 'react-native';

import { api } from '@/lib/api';
import { currentTheme, saveTheme, type ThemePref } from '@/lib/appearance';
import { haptic } from '@/lib/haptics';
import { useAuth } from '@/lib/auth';
import { useData } from '@/lib/data';
import { PERMISSION_MODES, usd } from '@/lib/format';
import type { PermissionMode } from '@/lib/types';

export default function Account() {
  const { me, server, signOut, refreshMe } = useAuth();
  const { models, threads, projects } = useData();
  const [theme, setTheme] = useState<ThemePref>(currentTheme());
  if (!me) return null;

  const b = me.budget;
  const ratio = b.limitCostUsd ? Math.min(1, b.usedCostUsd / b.limitCostUsd) : 0;
  const provider = models?.providers.find((p) => p.id === (me.provider ?? models.defaultProvider));

  const setDefaultMode = async (mode: PermissionMode) => {
    haptic.select();
    try {
      await api('/settings', { method: 'PATCH', body: { defaultPermissionMode: mode } });
      await refreshMe();
    } catch (e) {
      Alert.alert('Fehler', e instanceof Error ? e.message : String(e));
    }
  };

  const confirmSignOut = () =>
    Alert.alert('Abmelden?', `Du wirst von ${server} abgemeldet.`, [
      { text: 'Abbrechen', style: 'cancel' },
      { text: 'Abmelden', style: 'destructive', onPress: signOut },
    ]);

  return (
    <Host style={{ flex: 1 }}>
      <Form>
        <Section title="Konto">
          <LabeledContent label="Name">
            <Text>{me.user.name}</Text>
          </LabeledContent>
          <LabeledContent label="E-Mail">
            <Text>{me.user.email}</Text>
          </LabeledContent>
          <LabeledContent label="Rolle">
            <Text>{me.user.role === 'admin' ? 'Admin' : 'Mitglied'}</Text>
          </LabeledContent>
        </Section>

        {me.killSwitch.active && (
          <Section title="Not-Aus">
            <Text modifiers={[foregroundStyle('#FF453A')]}>
              {`Der Agent ist gestoppt${me.killSwitch.reason ? `: ${me.killSwitch.reason}` : '.'}`}
            </Text>
          </Section>
        )}

        <Section
          title="Nutzung diesen Monat"
          footer={<Text>{`${b.usedTokens.toLocaleString('de-DE')} Tokens`}</Text>}>
          <LabeledContent label="Kosten">
            <Text>{b.limitCostUsd ? `${usd(b.usedCostUsd)} von ${usd(b.limitCostUsd)}` : usd(b.usedCostUsd)}</Text>
          </LabeledContent>
          {b.limitCostUsd !== null && (
            <Gauge
              value={ratio}
              modifiers={[gaugeStyle('linearCapacity'), tint(ratio > 0.85 ? '#FF453A' : '#0A84FF')]}
            />
          )}
        </Section>

        <Section title="Darstellung">
          <Picker
            selection={theme}
            onSelectionChange={(v) => {
              haptic.select();
              setTheme(v as ThemePref);
              saveTheme(v as ThemePref);
            }}
            modifiers={[pickerStyle('segmented')]}>
            <Text modifiers={[tag('system')]}>System</Text>
            <Text modifiers={[tag('light')]}>Hell</Text>
            <Text modifiers={[tag('dark')]}>Dunkel</Text>
          </Picker>
        </Section>

        <Section
          title="Agent"
          footer={<Text>{'Gilt für neue Chats. Pro Chat änderst du es oben rechts im Menü.'}</Text>}>
          <LabeledContent label="Modell">
            <Text>{provider ? `${provider.label} · ${provider.defaultModel ?? 'Standard'}` : (me.providerProblem ?? 'Nicht eingerichtet')}</Text>
          </LabeledContent>
          <Picker
            label="Berechtigung"
            selection={me.settings.defaultPermissionMode}
            onSelectionChange={(v) => setDefaultMode(v as PermissionMode)}
            modifiers={[pickerStyle('menu')]}>
            {PERMISSION_MODES.filter((m) => m.id !== 'screen').map((m) => (
              <Text key={m.id} modifiers={[tag(m.id)]}>
                {m.label}
              </Text>
            ))}
          </Picker>
        </Section>

        <Section title="Server">
          <LabeledContent label="Adresse">
            <Text>{server}</Text>
          </LabeledContent>
          <LabeledContent label="Chats">
            <Text>{String(threads.length)}</Text>
          </LabeledContent>
          <LabeledContent label="Projekte">
            <Text>{String(projects.length)}</Text>
          </LabeledContent>
          <Button
            label="Im Browser öffnen"
            systemImage="safari"
            onPress={() => WebBrowser.openBrowserAsync(server)}
          />
        </Section>

        <Section>
          <Button label="Abmelden" role="destructive" onPress={confirmSignOut} />
        </Section>
      </Form>
    </Host>
  );
}
