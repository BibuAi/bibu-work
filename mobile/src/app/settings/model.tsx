import { Button, Form, Host, Picker, Section, Text } from '@expo/ui/swift-ui';
import { foregroundStyle, font, pickerStyle, tag, textSelection } from '@expo/ui/swift-ui/modifiers';
import * as Clipboard from 'expo-clipboard';
import { Stack } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';

import { errorText, Field, Footer, PrimaryButton, useLoad, useRun, Value } from '@/components/settings-ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { haptic } from '@/lib/haptics';
import type { ProviderId } from '@/lib/types';

type ChatgptStatus = {
  connected: boolean;
  needsReconnect: boolean;
  email: string | null;
  plan: string | null;
  flow:
    | { status: 'pending'; userCode: string; verificationUrl: string; expiresAt: string }
    | { status: 'error'; error: string }
    | null;
};

const PROVIDERS: { id: ProviderId; label: string }[] = [
  { id: 'chatgpt', label: 'ChatGPT' },
  { id: 'anthropic', label: 'Anthropic' },
  { id: 'openai', label: 'OpenAI kompatibel' },
];

function ChatgptSection({ onChange }: { onChange: () => void }) {
  const { data: st, setData, reload } = useLoad(() => api<ChatgptStatus>('/chatgpt'));
  const { busy, run } = useRun();
  const pending = st?.flow?.status === 'pending' ? st.flow : null;

  // While the code is shown, check every few seconds whether it was confirmed.
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(async () => {
      const next = await api<ChatgptStatus>('/chatgpt').catch(() => null);
      if (!next) return;
      setData(next);
      if (next.connected) {
        haptic.success();
        onChange();
      }
    }, 2500);
    return () => clearInterval(t);
  }, [pending, setData, onChange]);

  if (!st) return <Section title="ChatGPT Konto"><Text>Lädt …</Text></Section>;

  if (st.connected && !pending)
    return (
      <Section title="ChatGPT Konto">
        <Value label="Verbunden" value={[st.email, st.plan && `ChatGPT ${st.plan}`].filter(Boolean).join(' · ') || 'Ja'} />
        <Button
          label="Trennen"
          role="destructive"
          onPress={() => run(async () => {
            await api('/chatgpt', { method: 'DELETE' });
            await reload();
            onChange();
          })}
        />
      </Section>
    );

  if (pending)
    return (
      <Section
        title="ChatGPT Konto"
        footer={<Footer>{'Öffne die Seite von OpenAI, melde dich an und gib den Code ein. Die App wartet auf die Bestätigung.'}</Footer>}>
        <Text modifiers={[font({ size: 34, weight: 'bold', design: 'monospaced' }), textSelection(true)]}>{pending.userCode}</Text>
        <Button
          label="Code kopieren"
          systemImage="doc.on.doc"
          onPress={async () => {
            await Clipboard.setStringAsync(pending.userCode);
            haptic.success();
          }}
        />
        <Button
          label="Seite von OpenAI öffnen"
          systemImage="safari"
          onPress={async () => {
            await Clipboard.setStringAsync(pending.userCode);
            WebBrowser.openBrowserAsync(pending.verificationUrl);
          }}
        />
        <Button
          label="Abbrechen"
          role="destructive"
          onPress={() => run(async () => {
            await api('/chatgpt/device', { method: 'DELETE' });
            await reload();
          })}
        />
      </Section>
    );

  return (
    <Section
      title="ChatGPT Konto"
      footer={
        <Footer>
          {st.needsReconnect
            ? 'Die bisherige Anmeldung stammte aus einer Codex Datei und wird nicht mehr genutzt. Bitte neu verbinden.'
            : 'Du bekommst einen Code für die Seite von OpenAI. Die Anmeldung liegt verschlüsselt nur auf deinem Server.'}
        </Footer>
      }>
      {st.flow?.status === 'error' && <Text modifiers={[foregroundStyle('#FF453A')]}>{st.flow.error}</Text>}
      <Button
        label={busy ? 'Fordert an …' : 'Mit ChatGPT verbinden'}
        systemImage="link"
        onPress={() => run(async () => {
          await api('/chatgpt/device', { body: {} });
          await reload();
        })}
      />
    </Section>
  );
}

export default function ModelSettings() {
  const { me, refreshMe } = useAuth();
  const [provider, setProvider] = useState<ProviderId>(me?.settings.provider ?? me?.provider ?? 'chatgpt');
  const [model, setModel] = useState(me?.settings.model ?? '');
  const [anthropicKey, setAnthropicKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(me?.settings.openaiBaseUrl ?? '');
  const [openaiKey, setOpenaiKey] = useState('');
  const [models, setModels] = useState<{ id: string; name: string }[]>([]);
  const [modelErr, setModelErr] = useState<string | null>(null);
  const { busy, run } = useRun();

  useEffect(() => {
    let alive = true;
    api<{ models: { id: string; name: string }[]; error: string | null }>(`/models?provider=${provider}`)
      .then((r) => {
        if (!alive) return;
        setModels(r.models);
        setModelErr(r.error);
      })
      .catch((e) => alive && setModelErr(errorText(e)));
    return () => {
      alive = false;
    };
  }, [provider, me?.chatgpt?.connected]);

  if (!me) return null;
  const inst = me.instance;
  const allowKeys = inst?.allowUserKeys ?? true;
  const defaultModel =
    provider === 'anthropic' ? inst?.defaultModels.anthropic : provider === 'openai' ? inst?.defaultModels.openai : (inst?.defaultModels.chatgpt ?? models[0]?.id);
  const modelList = model && !models.some((m) => m.id === model) ? [{ id: model, name: model }, ...models] : models;

  const save = () =>
    run(async () => {
      const body: Record<string, unknown> = { provider, model: model || null };
      if (anthropicKey) body.anthropicApiKey = anthropicKey;
      if (provider === 'openai') body.openaiBaseUrl = baseUrl || null;
      if (openaiKey) body.openaiApiKey = openaiKey;
      await api('/settings', { method: 'PATCH', body });
      setAnthropicKey('');
      setOpenaiKey('');
      await refreshMe();
    }, 'Gespeichert');

  return (
    <>
      <Stack.Screen options={{ title: 'Modell' }} />
      <Host style={{ flex: 1 }}>
        <Form>
          <Section
            title="Anbieter"
            footer={<Footer>{'Schlüssel und Anmeldungen bleiben verschlüsselt im Core und gelangen nie in eine Box.'}</Footer>}>
            <Picker
              selection={provider}
              onSelectionChange={(v) => {
                haptic.select();
                setProvider(v as ProviderId);
                setModel('');
              }}
              modifiers={[pickerStyle('segmented')]}>
              {PROVIDERS.map((p) => (
                <Text key={p.id} modifiers={[tag(p.id)]}>
                  {p.label}
                </Text>
              ))}
            </Picker>
          </Section>

          {provider === 'chatgpt' && <ChatgptSection onChange={refreshMe} />}

          {provider === 'anthropic' && (
            <Section
              title="Anthropic"
              footer={
                <Footer>
                  {inst?.hasAnthropic
                    ? 'Der Admin hat einen Schlüssel hinterlegt. Lass das Feld leer, um ihn zu nutzen.'
                    : 'Trage deinen Anthropic API Schlüssel ein.'}
                </Footer>
              }>
              {allowKeys ? (
                <Field
                  secure
                  value=""
                  placeholder={me.settings.hasAnthropicKey ? 'Gespeichert, neu eintragen zum Ersetzen' : 'sk-ant-…'}
                  onChange={setAnthropicKey}
                />
              ) : (
                <Text>{'Eigene Schlüssel hat der Admin abgeschaltet.'}</Text>
              )}
            </Section>
          )}

          {provider === 'openai' && (
            <Section
              title="OpenAI kompatibel"
              footer={
                <Footer>
                  {inst?.hasOpenai
                    ? 'Der Admin hat eine Adresse eingerichtet. Lass die Felder leer, um sie zu nutzen.'
                    : 'Zum Beispiel Ollama, LM Studio, OpenRouter oder vLLM.'}
                </Footer>
              }>
              {allowKeys ? (
                <>
                  <Field url value={baseUrl} placeholder="https://api.beispiel.de/v1" onChange={setBaseUrl} />
                  <Field secure value="" placeholder={me.settings.hasOpenaiKey ? 'Schlüssel gespeichert' : 'API Schlüssel'} onChange={setOpenaiKey} />
                </>
              ) : (
                <Text>{'Eigene Adressen hat der Admin abgeschaltet.'}</Text>
              )}
            </Section>
          )}

          <Section
            title="Modell"
            footer={<Footer>{modelErr ? `Modellliste: ${modelErr}` : 'Gilt für neue Chats. Pro Chat wählst du das Modell in der Chatleiste.'}</Footer>}>
            <Picker
              label="Modell"
              selection={model}
              onSelectionChange={(v) => {
                haptic.select();
                setModel(String(v ?? ''));
              }}
              modifiers={[pickerStyle('menu')]}>
              <Text modifiers={[tag('')]}>{defaultModel ? `Standard (${defaultModel})` : 'Standard'}</Text>
              {modelList.map((m) => (
                <Text key={m.id} modifiers={[tag(m.id)]}>
                  {m.name}
                </Text>
              ))}
            </Picker>
            <Field value={model} placeholder="Oder Modellname eintragen" url onChange={setModel} />
          </Section>

          {me.providerProblem && (
            <Section>
              <Text modifiers={[foregroundStyle('#FF453A')]}>{me.providerProblem}</Text>
            </Section>
          )}

          <Section>
            <PrimaryButton label="Speichern" busy={busy} onPress={save} />
          </Section>
        </Form>
      </Host>
    </>
  );
}

