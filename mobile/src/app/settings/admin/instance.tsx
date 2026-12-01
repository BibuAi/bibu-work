import { Form, Host, Section, Text } from '@expo/ui/swift-ui';
import { Stack } from 'expo-router';

import { Footer, useLoad, Value } from '@/components/settings-ui';
import { api } from '@/lib/api';

type Instance = { appUrl: string; version: string; users: number; threads: number; firecrawl: string; browserless: string; dataDir: string };

export default function AdminInstance() {
  const { data: i, error } = useLoad(() => api<Instance>('/admin/instance'));
  return (
    <>
      <Stack.Screen options={{ title: 'Instanz' }} />
      <Host style={{ flex: 1 }}>
        <Form>
          {!i ? (
            <Section>
              <Text>{error ?? 'Lädt …'}</Text>
            </Section>
          ) : (
            <>
              <Section title="Betrieb">
                <Value label="Adresse" value={i.appUrl} />
                <Value label="Version" value={i.version} />
                <Value label="Lizenz" value="Open Source, MIT" />
              </Section>
              <Section title="Inhalt">
                <Value label="Nutzer" value={String(i.users)} />
                <Value label="Chats" value={String(i.threads)} />
              </Section>
              <Section
                title="Dienste"
                footer={<Footer>{'Sicherung: Volumes postgres-data und bibuwork-data regelmäßig sichern, zum Beispiel mit pg_dump und einem Backup des Daten Volumes.'}</Footer>}>
                <Value label="Firecrawl" value={i.firecrawl} />
                <Value label="Browserless" value={i.browserless} />
                <Value label="Daten" value={i.dataDir} />
              </Section>
            </>
          )}
        </Form>
      </Host>
    </>
  );
}
