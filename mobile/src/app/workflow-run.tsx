import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { api } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { useNav } from '@/lib/nav';
import { C } from '@/lib/theme';
import type { WorkflowDTO } from '@/lib/types';

// Sheet: fill in a workflow's parameters and start it, like RunWorkflowDialog in the web app.
export default function WorkflowRun() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { openThread } = useNav();
  const [wf, setWf] = useState<WorkflowDTO | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ workflow: WorkflowDTO }>(`/workflows/${id}`)
      .then((r) => {
        setWf(r.workflow);
        setValues(Object.fromEntries(r.workflow.params.map((p) => [p.key, p.defaultValue])));
      })
      .catch((e) => Alert.alert('Fehler', e instanceof Error ? e.message : String(e)));
  }, [id]);

  const start = async () => {
    if (!wf) return;
    const missing = wf.params.find((p) => p.required && !values[p.key]?.trim());
    if (missing) {
      haptic.warning();
      return Alert.alert('Angabe fehlt', `„${missing.label}“ ist ein Pflichtfeld.`);
    }
    setBusy(true);
    try {
      const r = await api<{ threadId: string }>(`/workflows/${wf.id}/run`, { body: { params: values } });
      haptic.success();
      openThread(r.threadId);
    } catch (e) {
      haptic.error();
      Alert.alert('Start fehlgeschlagen', e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  if (!wf)
    return (
      <View style={s.center}>
        <ActivityIndicator />
      </View>
    );

  return (
    <ScrollView style={{ backgroundColor: C.grouped }} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: wf.name }} />
      {wf.params.length === 0 ? (
        <Text style={s.hint}>
          {wf.steps.length} {wf.steps.length === 1 ? 'Schritt wird' : 'Schritte werden'} nacheinander in einem neuen Chat
          ausgeführt.
        </Text>
      ) : (
        wf.params.map((p) => (
          <View key={p.key} style={s.field}>
            <Text style={s.label}>
              {p.label}
              {p.required ? ' *' : ''}
            </Text>
            <TextInput
              value={values[p.key] ?? ''}
              onChangeText={(v) => setValues((prev) => ({ ...prev, [p.key]: v }))}
              placeholder={p.defaultValue || p.key}
              placeholderTextColor={C.tertiary}
              multiline
              style={s.input}
            />
          </View>
        ))
      )}
      <Pressable disabled={busy} onPress={start} style={({ pressed }) => [s.start, (pressed || busy) && { opacity: 0.7 }]}>
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.startText}>Workflow starten</Text>}
      </Pressable>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.grouped },
  content: { padding: 18, gap: 14 },
  hint: { fontSize: 15, color: C.secondary, lineHeight: 21 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '600', color: C.secondary, marginLeft: 4 },
  input: {
    backgroundColor: C.cell,
    borderRadius: 14,
    borderCurve: 'continuous',
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: C.label,
    minHeight: 46,
  },
  start: {
    height: 52,
    borderRadius: 26,
    backgroundColor: C.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  startText: { color: '#fff', fontSize: 17, fontWeight: '600' },
});
