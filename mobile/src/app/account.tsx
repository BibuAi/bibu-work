import {
  Button,
  Form,
  Gauge,
  Host,
  LabeledContent,
  Picker,
  RNHostView,
  Section,
  Text,
  Toggle,
} from '@expo/ui/swift-ui';
import { foregroundStyle, gaugeStyle, pickerStyle, tag, tint } from '@expo/ui/swift-ui/modifiers';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Alert, Linking } from 'react-native';

import { IconPicker } from '@/components/icon-picker';
import { Footer, NavRow, Value } from '@/components/settings-ui';
import { api } from '@/lib/api';
import { iconsSupported } from '@/lib/app-icon';
import { currentTheme, saveTheme, saveWorkOpen, workOpenDefault, type ThemePref } from '@/lib/appearance';
import { useAuth } from '@/lib/auth';
import { useData } from '@/lib/data';
import { PERMISSION_MODES, usd } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { liveActivitiesSupported } from '@/lib/live-activity';
import type { PermissionMode, ProviderId } from '@/lib/types';

const PROVIDER_LABEL: Record<ProviderId, string> = { chatgpt: 'ChatGPT', anthropic: 'Anthropic', openai: 'OpenAI' };

// Settings like the iOS Settings app: everything the web settings and admin pages offer, split
// into pages, plus what only the app has (appearance, app icon).
export default function Account() {
  const { me, server, signOut, refreshMe } = useAuth();
  const { threads, projects } = useData();
  const [theme, setTheme] = useState<ThemePref>(currentTheme());
  const [workOpen, setWorkOpen] = useState(workOpenDefault());
  if (!me) return null;

  const b = me.budget;
  const ratio = b.limitCostUsd ? Math.min(1, b.usedCostUsd / b.limitCostUsd) : 0;
  const provider = me.settings.provider ?? me.provider;
  const modelValue = provider ? `${PROVIDER_LABEL[provider]}${me.settings.model ? ` · ${me.settings.model}` : ''}` : 'Einrichten';

  const patch = async (body: Record<string, unknown>) => {
    haptic.select();
    try {
      await api('/settings', { method: 'PATCH', body });
      await refreshMe();
    } catch (e) {
      haptic.error();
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
          <Value label="Name" value={me.user.name} />
          <Value label="E-Mail" value={me.user.email} />
          <Value label="Rolle" value={me.user.role === 'admin' ? 'Admin' : 'Nutzer'} />
          <NavRow
            icon="person.badge.key"
            color="#0A84FF"
            title="Passkeys verwalten"
            onPress={() => {
              // Passkeys live on the web domain; the Apple web authentication session shares the
              // login from the app's passkey sign in.
              void WebBrowser.openAuthSessionAsync(`${server}/settings/passkeys`, 'bibuwork://done');
            }}
          />
        </Section>

        {me.killSwitch.active && (
          <Section>
            <Text modifiers={[foregroundStyle('#FF453A')]}>
              {`Not-Aus aktiv${me.killSwitch.reason ? `: ${me.killSwitch.reason}` : ''}`}
            </Text>
          </Section>
        )}
        {me.providerProblem && (
          <Section>
            <Text modifiers={[foregroundStyle('#FF9F0A')]}>{me.providerProblem}</Text>
          </Section>
        )}

        <Section title="Agent" footer={<Footer>{'Gilt für neue Chats. Pro Chat änderst du es in der Chatleiste.'}</Footer>}>
          <NavRow icon="cpu" color="#7C3AED" title="Modell" value={modelValue} href="/settings/model" />
          <Picker
            label="Berechtigung"
            systemImage="lock.shield"
            selection={me.settings.defaultPermissionMode}
            onSelectionChange={(v) => patch({ defaultPermissionMode: v as PermissionMode })}
            modifiers={[pickerStyle('menu')]}>
            {PERMISSION_MODES.filter((m) => m.id !== 'screen').map((m) => (
              <Text key={m.id} modifiers={[tag(m.id)]}>
                {m.label}
              </Text>
            ))}
          </Picker>
          <Toggle
            label="Memory nutzen"
            systemImage="brain"
            isOn={me.settings.memoryEnabled}
            onIsOnChange={(v) => patch({ memoryEnabled: v })}
          />
          <NavRow icon="brain.head.profile" color="#FF2D55" title="Gemerkte Einträge" href="/settings/memory" />
        </Section>

        <Section>
          <NavRow icon="bell.badge" color="#FF453A" title="Benachrichtigungen" href="/settings/notifications" />
          <NavRow
            icon="hand.raised"
            color="#FF9F0A"
            title="Freigaben und Not-Aus"
            value={me.killSwitch.active ? 'Not-Aus aktiv' : undefined}
            href="/settings/policy"
          />
          <NavRow
            icon="chart.bar"
            color="#30D158"
            title="Nutzung"
            value={b.limitCostUsd ? `${Math.round(ratio * 100)} %` : usd(b.usedCostUsd)}
            href="/settings/usage"
          />
        </Section>

        {b.limitCostUsd !== null && (
          <Section title="Budget diesen Monat" footer={<Footer>{`${b.usedTokens.toLocaleString('de-DE')} Tokens`}</Footer>}>
            <LabeledContent label="Kosten">
              <Text>{`${usd(b.usedCostUsd)} von ${usd(b.limitCostUsd)}`}</Text>
            </LabeledContent>
            <Gauge value={ratio} modifiers={[gaugeStyle('linearCapacity'), tint(ratio > 0.85 ? '#FF453A' : '#0A84FF')]} />
          </Section>
        )}

        {me.user.role === 'admin' && (
          <Section footer={<Footer>{'Nutzer, Einladungen, Modelle, Limits, Sicherheit, Protokoll und Runner.'}</Footer>}>
            <NavRow icon="shield.lefthalf.filled" color="#5856D6" title="Admin" href="/settings/admin" />
          </Section>
        )}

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
          <Toggle
            label="Arbeitsschritte aufgeklappt"
            systemImage="list.bullet.indent"
            isOn={workOpen}
            onIsOnChange={(v) => {
              haptic.select();
              setWorkOpen(v);
              saveWorkOpen(v);
            }}
          />
        </Section>

        <Section
          title="App-Icon"
          footer={<Footer>{iconsSupported() ? 'iOS bestätigt den Wechsel kurz mit einem Hinweis.' : 'Wechseln geht nur in der installierten App, nicht in Expo Go.'}</Footer>}>
          <RNHostView matchContents={{ vertical: true }}>
            <IconPicker />
          </RNHostView>
        </Section>

        <Section
          title="Live Aktivitäten"
          footer={
            <Footer>
              {liveActivitiesSupported()
                ? 'Laufende Chats erscheinen auf dem Sperrbildschirm und in der Dynamic Island. Ein- und ausschalten unter iOS Einstellungen > BibuWork.'
                : 'Nur in der installierten App, nicht in Expo Go.'}
            </Footer>
          }>
          <Button
            label="iOS Einstellungen öffnen"
            systemImage="gear"
            onPress={() => Linking.openSettings()}
          />
        </Section>

        <Section title="Server">
          <Value label="Adresse" value={server} />
          <Value label="Chats" value={String(threads.length)} />
          <Value label="Projekte" value={String(projects.length)} />
          <Button label="Im Browser öffnen" systemImage="safari" onPress={() => WebBrowser.openBrowserAsync(server)} />
        </Section>

        <Section>
          <Button label="Abmelden" role="destructive" onPress={confirmSignOut} />
        </Section>
      </Form>
    </Host>
  );
}
