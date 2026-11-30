import { Button, HStack, Host } from '@expo/ui/swift-ui';
import { buttonStyle, controlSize, tint } from '@expo/ui/swift-ui/modifiers';
import { GlassView } from 'expo-glass-effect';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';

import { api } from '@/lib/api';
import { haptic } from '@/lib/haptics';
import { C, MONO } from '@/lib/theme';
import type { ApprovalDTO } from '@/lib/types';

function inputPreview(input: unknown): string {
  if (input === null || input === undefined) return '';
  const i = input as Record<string, unknown>;
  const v = i.command ?? i.url ?? i.to ?? i.path ?? null;
  const raw = v !== null ? String(v) : JSON.stringify(input, null, 2);
  return raw.length > 400 ? `${raw.slice(0, 400)} …` : raw;
}

export function ApprovalCard({
  approval,
  threadTitle,
  onDecided,
  onOpenThread,
}: {
  approval: ApprovalDTO;
  threadTitle?: string;
  onOpenThread?: () => void;
  onDecided?: (a: ApprovalDTO) => void;
}) {
  const [busy, setBusy] = useState(false);
  const preview = inputPreview(approval.input);

  const decide = async (decision: 'approve' | 'deny' | 'always') => {
    setBusy(true);
    try {
      const a = await api<ApprovalDTO>(`/approvals/${approval.id}`, { body: { decision } });
      if (decision === 'deny') haptic.warning();
      else haptic.success();
      onDecided?.(a);
    } catch (e) {
      haptic.error();
      Alert.alert('Freigabe fehlgeschlagen', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <GlassView style={s.card} tintColor="rgba(255,159,10,0.12)">
      <View style={s.head}>
        <SymbolView name="hand.raised.fill" size={18} tintColor={C.orange} />
        <View style={{ flex: 1 }}>
          {threadTitle && (
            <Text style={s.thread} numberOfLines={1} onPress={onOpenThread}>
              {threadTitle}
              {onOpenThread ? " ›" : ""}
            </Text>
          )}
          <Text style={s.title}>{approval.title}</Text>
        </View>
      </View>
      {!!approval.description && <Text style={s.desc}>{approval.description}</Text>}
      {!!preview && (
        <Text style={s.input} numberOfLines={6} selectable>
          {preview}
        </Text>
      )}
      {approval.rules.length > 0 && (
        <Text style={s.rules}>{approval.rules.map((r) => r.detail || r.rule).join(' · ')}</Text>
      )}
      {busy ? (
        <ActivityIndicator style={{ alignSelf: 'flex-start', marginTop: 4 }} />
      ) : (
        <Host matchContents style={{ alignSelf: 'flex-start' }}>
          <HStack spacing={8}>
            <Button
              label="Ablehnen"
              role="destructive"
              onPress={() => decide('deny')}
              modifiers={[buttonStyle('glass'), controlSize('regular')]}
            />
            <Button
              label="Immer"
              onPress={() => decide('always')}
              modifiers={[buttonStyle('glass'), controlSize('regular')]}
            />
            <Button
              label="Erlauben"
              systemImage="checkmark"
              onPress={() => decide('approve')}
              modifiers={[buttonStyle('glassProminent'), controlSize('regular'), tint('#0A84FF')]}
            />
          </HStack>
        </Host>
      )}
    </GlassView>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 22, padding: 16, gap: 10, backgroundColor: 'rgba(255,159,10,0.08)' },
  head: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  thread: { fontSize: 12, color: C.secondary },
  title: { fontSize: 16, fontWeight: '600', color: C.label },
  desc: { fontSize: 14, color: C.secondary, lineHeight: 19 },
  input: {
    fontFamily: MONO,
    fontSize: 12,
    color: C.label,
    backgroundColor: C.fill,
    borderRadius: 10,
    padding: 10,
    overflow: 'hidden',
  },
  rules: { fontSize: 12, color: C.tertiary },
});
