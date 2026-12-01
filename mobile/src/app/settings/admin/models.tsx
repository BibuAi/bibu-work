import { Button, Form, Host, LabeledContent, Picker, Section, Text, Toggle } from '@expo/ui/swift-ui';
import { pickerStyle, tag } from '@expo/ui/swift-ui/modifiers';
import { Stack } from 'expo-router';
import { useState } from 'react';

import { Field, Footer, useLoad, useRun } from '@/components/settings-ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { haptic } from '@/lib/haptics';
import type { ProviderId } from '@/lib/types';

type Monitor = { maxSteps: number; maxStepCostUsd: number; maxJobCostUsd: number; maxConsecutiveErrors: number; maxRepeatedCalls: number };
type Models = {
  hasAnthropicKey: boolean;
  anthropicFromEnv: boolean;
  openaiBaseUrl: string | null;
  hasOpenaiKey: boolean;
  openaiFromEnv: boolean;
  defaultProvider: ProviderId | null;
  defaultModels: { anthropic: string; openai: string; chatgpt: string | null };
  allowUserKeys: boolean;
  prices: Record<string, { input: number; output: number }>;
  monitor: Monitor;
};

const MONITOR: { key: keyof Monitor; label: string; hint: string }[] = [
  { key: 'maxSteps', label: 'Schritte pro Job', hint: 'danach pausiert der Job' },
  { key: 'maxStepCostUsd', label: 'Kostenspitze pro Schritt ($)', hint: 'teurere Schritte pausieren' },
  { key: 'maxJobCostUsd', label: 'Kostengrenze pro Job ($)', hint: 'ab diesem Betrag Pause' },
  { key: 'maxConsecutiveErrors', label: 'Fehlerschleife', hint: 'Schritte, in denen alles scheitert' },
  { key: 'maxRepeatedCalls', label: 'Wiederholungen', hint: 'gleicher Aufruf hintereinander' },
];

const pricesText = (p: Models['prices']) =>
  Object.entries(p)
    .map(([k, v]) => `${k}: ${v.input} / ${v.output}`)
    .join('\n');

export default function AdminModels() {
  const { refreshMe } = useAuth();
  const { data: m, error, reload } = useLoad(() => api<Models>('/admin/models'));
  const [anthropicKey, setAnthropicKey] = useState('');
  const [baseUrl, setBaseUrl] = useState<string | null>(null);
  const [openaiKey, setOpenaiKey] = useState('');
  const [prices, setPrices] = useState<string | null>(null);
  const { busy, run } = useRun();

  const save = (body: Record<string, unknown>, done = 'Gespeichert') =>
    run(async () => {
      await api('/admin/models', { method: 'PATCH', body });
      await reload();
      await refreshMe();
    }, done);

  const saveQuiet = (body: Record<string, unknown>) =>
    run(async () => {
      await api('/admin/models', { method: 'PATCH', body });
      await reload();
      await refreshMe();
    });

  if (!m)
    return (
      <Host style={{ flex: 1 }}>
        <Form>
          <Section>
            <Text>{error ?? 'Lädt …'}</Text>
          </Section>
        </Form>
      </Host>
    );

  return (
    <>
      <Stack.Screen options={{ title: 'Modelle und Monitor' }} />
      <Host style={{ flex: 1 }}>
        <Form>
          <Section title="Standard">
            <Picker
              label="Anbieter"
              selection={m.defaultProvider ?? 'auto'}
              onSelectionChange={(v) => {
                haptic.select();
                saveQuiet({ defaultProvider: v === 'auto' ? null : v });
              }}
              modifiers={[pickerStyle('menu')]}>
              <Text modifiers={[tag('auto')]}>Automatisch</Text>
              <Text modifiers={[tag('chatgpt')]}>ChatGPT</Text>
              <Text modifiers={[tag('anthropic')]}>Anthropic</Text>
              <Text modifiers={[tag('openai')]}>OpenAI kompatibel</Text>
            </Picker>
            <Toggle
              label="Eigene Schlüssel erlauben"
              isOn={m.allowUserKeys}
              onIsOnChange={(v) => {
                haptic.select();
                saveQuiet({ allowUserKeys: v });
              }}
            />
          </Section>

          <Section
            title="Anthropic API"
            footer={<Footer>{m.anthropicFromEnv ? 'Schlüssel kommt aus ANTHROPIC_API_KEY. Ein Eintrag hier überschreibt ihn.' : 'Standardmodell wird beim Verlassen des Feldes gespeichert.'}</Footer>}>
            <Field secure value="" placeholder={m.hasAnthropicKey ? 'Gespeichert, neu eintragen zum Ersetzen' : 'sk-ant-…'} onChange={setAnthropicKey} />
            {!!anthropicKey && (
              <Button label="Schlüssel speichern" onPress={() => save({ anthropicApiKey: anthropicKey }).then(() => setAnthropicKey(''))} />
            )}
            {m.hasAnthropicKey && !m.anthropicFromEnv && (
              <Button label="Schlüssel entfernen" role="destructive" onPress={() => save({ anthropicApiKey: null })} />
            )}
            <LabeledContent label="Modell">
              <Field url value={m.defaultModels.anthropic} placeholder="Modellname" onCommit={(v) => saveQuiet({ defaultModels: { anthropic: v.trim() } })} />
            </LabeledContent>
          </Section>

          <Section title="OpenAI kompatibel" footer={<Footer>{m.openaiFromEnv ? 'Werte kommen aus der Umgebung. Einträge hier überschreiben sie.' : 'Zum Beispiel Ollama, LM Studio, OpenRouter oder vLLM.'}</Footer>}>
            <Field url value={baseUrl ?? m.openaiBaseUrl ?? ''} placeholder="https://api.beispiel.de/v1" onChange={setBaseUrl} />
            <Field secure value="" placeholder={m.hasOpenaiKey ? 'Schlüssel gespeichert' : 'API Schlüssel'} onChange={setOpenaiKey} />
            <Button
              label="Adresse und Schlüssel speichern"
              onPress={() =>
                save({ openaiBaseUrl: (baseUrl ?? m.openaiBaseUrl ?? '') || null, ...(openaiKey ? { openaiApiKey: openaiKey } : {}) }).then(() => {
                  setOpenaiKey('');
                  setBaseUrl(null);
                })
              }
            />
            <LabeledContent label="Modell">
              <Field url value={m.defaultModels.openai} placeholder="Modellname" onCommit={(v) => saveQuiet({ defaultModels: { openai: v.trim() } })} />
            </LabeledContent>
          </Section>

          <Section title="ChatGPT Konto" footer={<Footer>{'Jede Person verbindet ihr eigenes Konto. Ohne Eintrag nimmt BibuWork das erste Modell des Kontos.'}</Footer>}>
            <LabeledContent label="Modell">
              <Field url value={m.defaultModels.chatgpt ?? ''} placeholder="automatisch" onCommit={(v) => saveQuiet({ defaultModels: { chatgpt: v.trim() } })} />
            </LabeledContent>
          </Section>

          <Section title="Monitor" footer={<Footer>{'Grenzen, bei denen ein Job pausiert. Wird beim Verlassen des Feldes gespeichert.'}</Footer>}>
            {MONITOR.map((x) => (
              <LabeledContent key={x.key} label={x.label}>
                <Field
                  numeric
                  value={String(m.monitor[x.key])}
                  placeholder={x.hint}
                  onCommit={(v) => {
                    const n = Number(v.replace(',', '.'));
                    if (Number.isFinite(n)) saveQuiet({ monitor: { [x.key]: n } });
                  }}
                />
              </LabeledContent>
            ))}
          </Section>

          <Section title="Preise pro Million Tokens" footer={<Footer>{'Eine Zeile pro Modell: modell: eingabe / ausgabe. Eigene Preise überschreiben die eingebauten.'}</Footer>}>
            <Field multiline url value={prices ?? pricesText(m.prices)} placeholder="mein-modell: 0.5 / 1.5" onChange={setPrices} />
            <Button
              label={busy ? 'Speichert …' : 'Preise speichern'}
              onPress={() => {
                const out: Record<string, { input: number; output: number }> = {};
                for (const line of (prices ?? pricesText(m.prices)).split('\n')) {
                  const mm = /^\s*([^:]+):\s*([\d.,]+)\s*\/\s*([\d.,]+)/.exec(line);
                  if (mm?.[1] && mm[2] && mm[3]) out[mm[1].trim()] = { input: Number(mm[2].replace(',', '.')), output: Number(mm[3].replace(',', '.')) };
                }
                save({ prices: out }).then(() => setPrices(null));
              }}
            />
          </Section>
        </Form>
      </Host>
    </>
  );
}
