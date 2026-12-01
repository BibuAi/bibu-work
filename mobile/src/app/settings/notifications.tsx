import { Button, Form, Host, Section, Toggle } from '@expo/ui/swift-ui';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Linking } from 'react-native';

import { Field, Footer, useRun } from '@/components/settings-ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { haptic } from '@/lib/haptics';
import type { NotificationPrefs } from '@/lib/types';

const DEFAULTS: NotificationPrefs = {
  channels: { push: true, ntfy: false, email: false },
  events: { update: false, checkpoint: false, done: true, error: true, paused: true, approval: true },
  ntfyUrl: 'https://ntfy.sh',
  ntfyTopic: '',
  ntfyToken: '',
};

const EVENTS: { key: keyof NotificationPrefs['events']; label: string; icon: 'checkmark.circle' | 'hand.raised' | 'pause.circle' | 'exclamationmark.triangle' | 'flag' | 'bell' }[] = [
  { key: 'done', label: 'Fertig', icon: 'checkmark.circle' },
  { key: 'approval', label: 'Freigabe nötig', icon: 'hand.raised' },
  { key: 'paused', label: 'Pausiert', icon: 'pause.circle' },
  { key: 'error', label: 'Fehler', icon: 'exclamationmark.triangle' },
  { key: 'checkpoint', label: 'Prüfpunkte', icon: 'flag' },
  { key: 'update', label: 'Sonstige Updates', icon: 'bell' },
];

export default function NotificationSettings() {
  const { me, refreshMe } = useAuth();
  const [prefs, setPrefs] = useState<NotificationPrefs>({ ...DEFAULTS, ...me?.settings.notifications });
  const { run } = useRun();

  const save = (next: NotificationPrefs) => {
    haptic.select();
    setPrefs(next);
    run(async () => {
      await api('/settings', { method: 'PATCH', body: { notifications: next } });
      await refreshMe();
    });
  };

  return (
    <>
      <Stack.Screen options={{ title: 'Benachrichtigungen' }} />
      <Host style={{ flex: 1 }}>
        <Form>
          <Section
            title="ntfy"
            footer={
              <Footer>
                {'Für Push aufs iPhone: Installiere die App ntfy, abonniere dort dasselbe Thema und schalte ntfy hier ein. Nimm ein schwer zu erratendes Thema.'}
              </Footer>
            }>
            <Toggle
              label="Über ntfy senden"
              systemImage="iphone.radiowaves.left.and.right"
              isOn={prefs.channels.ntfy}
              onIsOnChange={(v) => save({ ...prefs, channels: { ...prefs.channels, ntfy: v } })}
            />
            {prefs.channels.ntfy && (
              <>
                <Field url value={prefs.ntfyUrl} placeholder="https://ntfy.sh" onCommit={(v) => save({ ...prefs, ntfyUrl: v.trim() })} />
                <Field url value={prefs.ntfyTopic} placeholder="Thema, z. B. bibu-geheim-123" onCommit={(v) => save({ ...prefs, ntfyTopic: v.trim() })} />
                <Field secure value={prefs.ntfyToken} placeholder="Token (optional)" onCommit={(v) => save({ ...prefs, ntfyToken: v })} />
                <Button
                  label="ntfy App öffnen"
                  systemImage="arrow.up.forward.app"
                  onPress={() =>
                    Linking.openURL(
                      prefs.ntfyTopic
                        ? `ntfy://${prefs.ntfyUrl.replace(/^https?:\/\//, '')}/${encodeURIComponent(prefs.ntfyTopic)}`
                        : 'https://apps.apple.com/app/ntfy/id1625396347',
                    ).catch(() => Linking.openURL('https://apps.apple.com/app/ntfy/id1625396347'))
                  }
                />
              </>
            )}
          </Section>

          <Section
            title="Weitere Wege"
            footer={
              <Footer>
                {me?.instance && !me.instance.emailAvailable
                  ? 'E-Mail geht erst, wenn der Admin einen SMTP Server einrichtet. Web Push schaltest du im Browser ein.'
                  : 'Web Push gilt für Browser, in denen du es in der Weboberfläche eingeschaltet hast.'}
              </Footer>
            }>
            <Toggle
              label={`E-Mail${me ? ` an ${me.user.email}` : ''}`}
              systemImage="envelope"
              isOn={prefs.channels.email}
              onIsOnChange={(v) => save({ ...prefs, channels: { ...prefs.channels, email: v } })}
            />
            <Toggle
              label="Web Push im Browser"
              systemImage="safari"
              isOn={prefs.channels.push}
              onIsOnChange={(v) => save({ ...prefs, channels: { ...prefs.channels, push: v } })}
            />
          </Section>

          <Section title="Wann">
            {EVENTS.map((e) => (
              <Toggle
                key={e.key}
                label={e.label}
                systemImage={e.icon}
                isOn={prefs.events[e.key]}
                onIsOnChange={(v) => save({ ...prefs, events: { ...prefs.events, [e.key]: v } })}
              />
            ))}
          </Section>

          <Section>
            <Button
              label="Test senden"
              systemImage="paperplane"
              onPress={() => run(() => api('/notifications/test', { body: {} }), 'Test gesendet')}
            />
          </Section>
        </Form>
      </Host>
    </>
  );
}
