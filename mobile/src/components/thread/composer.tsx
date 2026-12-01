import { Button, HStack, Host, Menu, Section, Toggle } from '@expo/ui/swift-ui';
import {
  buttonBorderShape,
  buttonStyle,
  controlSize,
  fixedSize,
  labelStyle,
  lineLimit,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import * as DocumentPicker from 'expo-document-picker';
import { GlassView } from 'expo-glass-effect';
import * as ImagePicker from 'expo-image-picker';
import { SymbolView } from 'expo-symbols';
import { useImperativeHandle, useRef, useState, type ComponentRef, type Ref } from 'react';
import { Alert, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { bytes, permissionMode, PERMISSION_MODES } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { C } from '@/lib/theme';
import type { ModelOptions, PermissionMode, ProviderId } from '@/lib/types';

export type Attachment = { uri: string; name: string; mimeType: string; size: number };

/** Lets the chat put text into the bar (edit a message, ask about a selection, start from an answer). */
export type ComposerHandle = {
  setText: (text: string) => void;
  quote: (text: string) => void;
  /** Adds text at the end, for example "@Name " in a group chat. */
  insert: (text: string) => void;
  focus: () => void;
};

const BLUE = '#0A84FF';
const pill = [buttonStyle('bordered'), controlSize('small'), buttonBorderShape('capsule'), tint('#8E8E93')];

export function Composer({
  ref,
  onSend,
  onStop,
  working,
  placeholder,
  mode,
  screenAllowed,
  onMode,
  models,
  provider,
  model,
  modelName,
  onModel,
}: {
  onSend: (text: string, attachments: Attachment[]) => Promise<void>;
  onStop: () => void;
  working: boolean;
  placeholder: string;
  mode: PermissionMode;
  screenAllowed: boolean;
  onMode: (m: PermissionMode) => void;
  models: ModelOptions | null;
  provider: ProviderId | null;
  model: string | null;
  modelName: string;
  onModel: (p: ProviderId | null, m: string | null) => void;
  ref?: Ref<ComposerHandle>;
}) {
  const [text, setText] = useState('');
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  useImperativeHandle(ref, () => ({
    setText: (t: string) => {
      setText(t);
      setTimeout(() => inputRef.current?.focus(), 50);
    },
    insert: (t: string) => {
      setText((prev) => `${prev && !/\s$/.test(prev) ? `${prev} ` : prev}${t}`);
      setTimeout(() => inputRef.current?.focus(), 50);
    },
    quote: (t: string) => {
      const q = t
        .trim()
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n');
      setText((prev) => `${prev ? `${prev.trimEnd()}\n\n` : ''}${q}\n\n`);
      setTimeout(() => inputRef.current?.focus(), 50);
    },
    focus: () => inputRef.current?.focus(),
  }));
  const [files, setFiles] = useState<Attachment[]>([]);
  const [sending, setSending] = useState(false);
  const canSend = !sending && (text.trim().length > 0 || files.length > 0);
  const showStop = working && !canSend;
  const current = permissionMode(mode);
  const modes = PERMISSION_MODES.filter((m) => m.id !== 'screen' || screenAllowed || mode === 'screen');

  const add = (list: Attachment[]) => setFiles((prev) => [...prev, ...list].slice(0, 20));

  const pickPhotos = async () => {
    haptic.tap();
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: true,
      quality: 0.85,
    });
    if (r.canceled) return;
    add(
      r.assets.map((a, i) => ({
        uri: a.uri,
        name: a.fileName ?? `foto-${Date.now()}-${i}.jpg`,
        mimeType: a.mimeType ?? 'image/jpeg',
        size: a.fileSize ?? 0,
      })),
    );
  };

  const takePhoto = async () => {
    haptic.tap();
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return Alert.alert('Kein Kamerazugriff', 'Erlaube den Zugriff in den Einstellungen.');
    const r = await ImagePicker.launchCameraAsync({ quality: 0.85 });
    if (r.canceled) return;
    const a = r.assets[0];
    if (a)
      add([
        { uri: a.uri, name: a.fileName ?? `kamera-${Date.now()}.jpg`, mimeType: a.mimeType ?? 'image/jpeg', size: a.fileSize ?? 0 },
      ]);
  };

  const pickFiles = async () => {
    haptic.tap();
    const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
    if (r.canceled) return;
    add(
      r.assets.map((a) => ({
        uri: a.uri,
        name: a.name,
        mimeType: a.mimeType ?? 'application/octet-stream',
        size: a.size ?? 0,
      })),
    );
  };

  const send = async () => {
    if (showStop) {
      haptic.firm();
      onStop();
      return;
    }
    if (!canSend) return;
    const t = text.trim();
    const f = files;
    setSending(true);
    setText('');
    setFiles([]);
    Keyboard.dismiss();
    haptic.tap();
    try {
      await onSend(t, f);
    } catch (e) {
      setText(t);
      setFiles(f);
      haptic.error();
      Alert.alert('Senden fehlgeschlagen', e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={s.wrap}>
      <GlassView style={s.box} isInteractive>
        {files.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
            {files.map((f, i) => (
              <View key={`${f.uri}-${i}`} style={s.chip}>
                <SymbolView name={f.mimeType.startsWith('image/') ? 'photo' : 'doc'} size={14} tintColor={C.secondary} />
                <Text style={s.chipText} numberOfLines={1}>
                  {f.name}
                </Text>
                {f.size > 0 && <Text style={s.chipSize}>{bytes(f.size)}</Text>}
                <Pressable
                  hitSlop={8}
                  onPress={() => {
                    haptic.select();
                    setFiles((prev) => prev.filter((_, j) => j !== i));
                  }}>
                  <SymbolView name="xmark.circle.fill" size={16} tintColor={C.tertiary} />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        )}
        <TextInput
          ref={inputRef}
          value={text}
          onChangeText={setText}
          placeholder={placeholder}
          placeholderTextColor={C.tertiary}
          multiline
          style={s.input}
        />
        <View style={s.bar}>
          <Host matchContents>
            <HStack spacing={6}>
              <Menu
                label="Anhang"
                systemImage="plus"
                modifiers={[buttonStyle('bordered'), controlSize('small'), labelStyle('iconOnly'), buttonBorderShape('circle'), tint('#8E8E93')]}>
                <Button label="Fotomediathek" systemImage="photo.on.rectangle" onPress={pickPhotos} />
                <Button label="Kamera" systemImage="camera" onPress={takePhoto} />
                <Button label="Datei" systemImage="folder" onPress={pickFiles} />
              </Menu>
              <Menu label={modelName} systemImage="cpu" modifiers={[...pill, lineLimit(1), fixedSize()]}>
                <Toggle label="Standard" isOn={!provider && !model} onIsOnChange={() => onModel(null, null)} />
                {(models?.providers ?? []).map((p) => (
                  <Section key={p.id} title={p.label}>
                    {p.models.slice(0, 40).map((m) => (
                      <Toggle
                        key={m.id}
                        label={m.name}
                        isOn={provider === p.id && (model ?? p.defaultModel) === m.id}
                        onIsOnChange={() => onModel(p.id, m.id)}
                      />
                    ))}
                  </Section>
                ))}
              </Menu>
              {mode === 'screen' && (
              <Menu label={current.label} systemImage={current.icon} modifiers={[...pill, fixedSize()]}>
                <Section title="Berechtigung für diesen Chat">
                  {modes.map((m) => (
                    <Toggle
                      key={m.id}
                      label={m.label}
                      systemImage={m.icon}
                      isOn={m.id === mode}
                      onIsOnChange={() => onMode(m.id)}
                    />
                  ))}
                </Section>
              </Menu>
              )}
            </HStack>
          </Host>
          <View style={{ flex: 1 }} />
          <Pressable
            onPress={send}
            disabled={!canSend && !showStop}
            style={({ pressed }) => [
              s.send,
              { backgroundColor: showStop ? C.label : canSend ? BLUE : C.fillStrong },
              pressed && { opacity: 0.7 },
            ]}>
            <SymbolView
              name={showStop ? 'stop.fill' : 'arrow.up'}
              size={showStop ? 13 : 16}
              weight="bold"
              tintColor={showStop ? C.background : canSend ? '#fff' : C.tertiary}
            />
          </Pressable>
        </View>
      </GlassView>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { paddingHorizontal: 10, paddingTop: 6 },
  box: { borderRadius: 26, borderCurve: 'continuous', paddingTop: 4, paddingBottom: 8, paddingHorizontal: 8 },
  chips: { gap: 8, paddingHorizontal: 4, paddingTop: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: C.fill,
    maxWidth: 240,
  },
  chipText: { fontSize: 13, color: C.label, flexShrink: 1 },
  chipSize: { fontSize: 12, color: C.tertiary },
  input: {
    fontSize: 17,
    lineHeight: 22,
    color: C.label,
    paddingHorizontal: 8,
    paddingTop: 10,
    paddingBottom: 8,
    minHeight: 40,
    maxHeight: 160,
  },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  send: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
});
