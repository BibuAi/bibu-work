import { Chart, Form, Gauge, Host, Picker, Section, Text } from '@expo/ui/swift-ui';
import { frame, gaugeStyle, pickerStyle, tag, tint } from '@expo/ui/swift-ui/modifiers';
import { Stack } from 'expo-router';
import { useState } from 'react';

import { Footer, useLoad, Value } from '@/components/settings-ui';
import { api } from '@/lib/api';
import { usd } from '@/lib/format';
import { haptic } from '@/lib/haptics';

type Usage = {
  days: number;
  daily: { day: string; tokens: number; cost: number }[];
  byModel: { model: string; provider: string; tokens: number; cost: number }[];
  byProject: { projectId: string | null; name: string | null; tokens: number; cost: number }[];
  totals: { input: number; output: number; cost: number; chatgptCost: number };
  month: { usedCostUsd: number; usedTokens: number; limitCostUsd: number | null; limitTokens: number | null; exceeded: boolean; reason: string | null };
  jobsDone: number;
};

const tokens = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} Mio.` : n >= 1000 ? `${Math.round(n / 1000).toLocaleString('de-DE')} Tsd.` : String(n);

const pct = (part: number, all: number) => `${Math.round((part / (all || 1)) * 100)} %`;

export default function UsageSettings() {
  const [days, setDays] = useState<'7' | '30'>('30');
  const { data: u, error } = useLoad(() => api<Usage>(`/usage?days=${days}`), [days]);

  const series = (() => {
    const n = Number(days);
    const map = new Map((u?.daily ?? []).map((d) => [d.day, d.tokens]));
    const out: { x: string; y: number }[] = [];
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86_400_000);
      const key = d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
      out.push({ x: `${d.getDate()}.${d.getMonth() + 1}.`, y: map.get(key) ?? 0 });
    }
    return out;
  })();

  const m = u?.month;
  const ratio = m?.limitCostUsd ? Math.min(1, m.usedCostUsd / m.limitCostUsd) : 0;
  const projTotal = u?.byProject.reduce((a, b) => a + b.tokens, 0) ?? 0;
  const modelTotal = u?.byModel.reduce((a, b) => a + b.tokens, 0) ?? 0;

  return (
    <>
      <Stack.Screen options={{ title: 'Nutzung' }} />
      <Host style={{ flex: 1 }}>
        <Form>
          <Section>
            <Picker
              selection={days}
              onSelectionChange={(v) => {
                haptic.select();
                setDays(v as '7' | '30');
              }}
              modifiers={[pickerStyle('segmented')]}>
              <Text modifiers={[tag('7')]}>7 Tage</Text>
              <Text modifiers={[tag('30')]}>30 Tage</Text>
            </Picker>
          </Section>

          {!u ? (
            <Section>
              <Text>{error ?? 'Lädt …'}</Text>
            </Section>
          ) : (
            <>
              <Section
                title="Überblick"
                footer={
                  <Footer>
                    {u.totals.chatgptCost > 0
                      ? `Davon ${usd(u.totals.chatgptCost)} über das ChatGPT Abo (geschätzter API Gegenwert).`
                      : 'Kosten zu Listenpreisen der Modelle.'}
                  </Footer>
                }>
                <Value label="Tokens" value={tokens(u.totals.input + u.totals.output)} />
                <Value label="Davon rein / raus" value={`${tokens(u.totals.input)} / ${tokens(u.totals.output)}`} />
                <Value label="Erledigte Aufgaben" value={String(u.jobsDone)} />
                <Value label="Kosten" value={usd(u.totals.cost)} />
              </Section>

              <Section title="Tokens pro Tag">
                <Chart
                  type="bar"
                  data={series}
                  barStyle={{ cornerRadius: 3 }}
                  modifiers={[frame({ height: 170 })]}
                  style={{ height: 170 }}
                />
              </Section>

              {m && (
                <Section title="Budget im Monat" footer={m.reason ? <Footer>{m.reason}</Footer> : undefined}>
                  <Value label="Kosten" value={m.limitCostUsd !== null ? `${usd(m.usedCostUsd)} von ${usd(m.limitCostUsd)}` : `${usd(m.usedCostUsd)}, kein Limit`} />
                  {m.limitCostUsd !== null && (
                    <Gauge value={ratio} modifiers={[gaugeStyle('linearCapacity'), tint(ratio > 0.85 ? '#FF453A' : '#0A84FF')]} />
                  )}
                  {m.limitTokens !== null && <Value label="Tokens" value={`${tokens(m.usedTokens)} von ${tokens(m.limitTokens)}`} />}
                </Section>
              )}

              {u.byProject.length > 0 && (
                <Section title="Nach Projekt">
                  {u.byProject.map((p) => (
                    <Value key={p.projectId ?? 'none'} label={p.name ?? 'Ohne Projekt'} value={`${pct(p.tokens, projTotal)} · ${usd(p.cost)}`} />
                  ))}
                </Section>
              )}
              {u.byModel.length > 0 && (
                <Section title="Nach Modell" footer={<Footer>{'Der Admin kann Preise anpassen und monatliche Limits setzen.'}</Footer>}>
                  {u.byModel.map((p) => (
                    <Value key={`${p.provider}-${p.model}`} label={p.model} value={`${pct(p.tokens, modelTotal)} · ${usd(p.cost)}`} />
                  ))}
                </Section>
              )}
            </>
          )}
        </Form>
      </Host>
    </>
  );
}
