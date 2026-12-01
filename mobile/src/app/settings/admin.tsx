import { Form, Host, Section } from '@expo/ui/swift-ui';
import { Stack } from 'expo-router';

import { Footer, NavRow } from '@/components/settings-ui';

export default function AdminHome() {
  return (
    <>
      <Stack.Screen options={{ title: 'Admin' }} />
      <Host style={{ flex: 1 }}>
        <Form>
          <Section footer={<Footer>{'Gilt für alle Nutzer dieses Servers.'}</Footer>}>
            <NavRow icon="person.2" color="#0A84FF" title="Nutzer" href="/settings/admin/users" />
            <NavRow icon="envelope.open" color="#30B0C7" title="Einladungen" href="/settings/admin/invites" />
          </Section>
          <Section>
            <NavRow icon="cpu" color="#7C3AED" title="Modelle und Monitor" href="/settings/admin/models" />
            <NavRow icon="shield.lefthalf.filled" color="#FF453A" title="Sicherheit" href="/settings/admin/safety" />
            <NavRow icon="list.bullet.rectangle" color="#FF9F0A" title="Protokoll" href="/settings/admin/audit" />
          </Section>
          <Section>
            <NavRow icon="server.rack" color="#30D158" title="Runner" href="/settings/admin/runners" />
            <NavRow icon="info.circle" color="#8E8E93" title="Instanz" href="/settings/admin/instance" />
          </Section>
        </Form>
      </Host>
    </>
  );
}
